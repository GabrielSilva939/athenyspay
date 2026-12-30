<?php
defined( 'ABSPATH' ) || exit;

/** Liga o pedido da loja à cobrança da Athenys: cria o Pix, mostra na página do pedido e confirma quando ele cai. */
class Athenys_Pay_Orders {

	const PAYMENT = '_athenys_payment_id';
	const CODE    = '_athenys_pix_code';
	const QR      = '_athenys_pix_qr';
	const EXPIRES = '_athenys_pix_expires';
	const TRY_NO  = '_athenys_pix_try';
	const OLD     = '_athenys_old_payments';

	public static function init() {
		// O Pix vem antes do resumo. Tema que não tem esse espaço mostra no lugar da forma de pagamento.
		add_action( 'woocommerce_before_thankyou', array( __CLASS__, 'render' ), 5 );
		add_action( 'woocommerce_thankyou_athenys_pix', array( __CLASS__, 'render' ), 5 );
		add_action( 'woocommerce_email_before_order_table', array( __CLASS__, 'email' ), 10, 3 );
		add_action( 'woocommerce_api_athenys_pay', array( __CLASS__, 'postback' ) );
		add_action( 'wc_ajax_athenys_pay_status', array( __CLASS__, 'status' ) );
		add_action( 'athenys_pay_check_order', array( __CLASS__, 'scheduled_check' ) );
	}

	private static function gateway() {
		$all = WC()->payment_gateways()->payment_gateways();
		return isset( $all['athenys_pix'] ) ? $all['athenys_pix'] : null;
	}

	private static function cents( WC_Order $order ) {
		return (int) round( (float) $order->get_total() * 100 );
	}

	/** CPF ou CNPJ, se a loja usa um plugin de campos brasileiros. */
	private static function document( WC_Order $order ) {
		foreach ( array( '_billing_cpf', '_billing_cnpj' ) as $key ) {
			$digits = preg_replace( '/\D/', '', (string) $order->get_meta( $key ) );
			if ( in_array( strlen( $digits ), array( 11, 14 ), true ) ) {
				return $digits;
			}
		}
		return null;
	}

	/**
	 * Deixa o pedido com um Pix que ainda pode ser pago, sem criar outro à toa.
	 *
	 * @return true|WP_Error
	 */
	public static function ensure_payment( WC_Order $order, Athenys_Pay_API $api ) {
		$cents = self::cents( $order );
		$old   = (string) $order->get_meta( self::PAYMENT );
		if ( $old ) {
			$payment = $api->get_payment( $old );
			if ( ! is_wp_error( $payment ) && 'pending' === $payment['status'] && $cents === (int) $payment['amount_cents'] ) {
				return true;
			}
		}
		$try   = (int) $order->get_meta( self::TRY_NO ) + 1;
		$names = array();
		foreach ( $order->get_items() as $item ) {
			$names[] = $item->get_quantity() > 1 ? $item->get_quantity() . 'x ' . $item->get_name() : $item->get_name();
		}
		$name = trim( $order->get_formatted_billing_full_name() );
		$body = array(
			'amount'             => $cents,
			'description'        => mb_substr( 'Pedido ' . $order->get_order_number() . ': ' . implode( ' + ', $names ), 0, 200 ),
			'external_reference' => (string) $order->get_order_number(),
			'customer'           => array_filter(
				array(
					'name'     => mb_substr( $name ? $name : $order->get_billing_company(), 0, 120 ),
					'email'    => $order->get_billing_email(),
					'document' => self::document( $order ),
					'phone'    => $order->get_billing_phone(),
				)
			),
			'metadata'           => array( 'store' => 'woocommerce', 'order_id' => (string) $order->get_id() ),
		);
		// A Athenys só avisa endereços seguros. Sem HTTPS, a própria página do pedido consulta o pagamento.
		$postback = add_query_arg( array( 'order' => $order->get_id(), 'key' => $order->get_order_key() ), WC()->api_request_url( 'athenys_pay' ) );
		if ( 0 === strpos( $postback, 'https://' ) ) {
			$body['postback_url'] = $postback;
		}
		$payment = $api->create_payment( $body, 'wc-' . substr( md5( home_url() ), 0, 10 ) . '-' . $order->get_id() . '-' . $try . '-' . $cents );
		if ( is_wp_error( $payment ) ) {
			return $payment;
		}
		if ( $old && $old !== $payment['id'] ) {
			$order->update_meta_data( self::OLD, array_merge( (array) $order->get_meta( self::OLD ), array( $old ) ) );
		}
		$order->update_meta_data( self::PAYMENT, $payment['id'] );
		$order->update_meta_data( self::CODE, $payment['pix']['copy_paste_code'] );
		$order->update_meta_data( self::QR, isset( $payment['pix']['qr_code_svg'] ) ? $payment['pix']['qr_code_svg'] : '' );
		$order->update_meta_data( self::EXPIRES, $payment['expires_at'] );
		$order->update_meta_data( self::TRY_NO, $try );
		$order->save();
		if ( function_exists( 'as_schedule_single_action' ) ) {
			as_schedule_single_action( strtotime( $payment['expires_at'] ) + 90, 'athenys_pay_check_order', array( $order->get_id() ), 'athenys-pay' );
		}
		return true;
	}

	/**
	 * Confere o pagamento na Athenys e acerta o pedido. É o único lugar que marca um pedido como pago:
	 * o aviso recebido nunca é usado como prova, só como motivo para conferir.
	 */
	public static function sync( WC_Order $order ) {
		$gateway = self::gateway();
		$id      = (string) $order->get_meta( self::PAYMENT );
		if ( ! $gateway || ! $id || 'athenys_pix' !== $order->get_payment_method() || $order->is_paid() ) {
			return;
		}
		$payment = $gateway->api()->get_payment( $id );
		if ( is_wp_error( $payment ) || $id !== $payment['id'] ) {
			return;
		}
		if ( 'paid' === $payment['status'] ) {
			if ( self::cents( $order ) !== (int) $payment['amount_cents'] ) {
				if ( ! $order->get_meta( '_athenys_mismatch' ) ) {
					$order->update_meta_data( '_athenys_mismatch', 1 );
					$order->save();
					$order->add_order_note( 'O Pix foi pago, mas o total do pedido mudou depois. Confira antes de enviar.' );
				}
				return;
			}
			// Aviso e página do pedido podem chegar juntos: só o primeiro confirma.
			// Se ele parou no meio, a próxima consulta retoma depois de um minuto.
			$lock = 'athenys_paid_' . $id;
			if ( ! add_option( $lock, time(), '', false ) ) {
				if ( time() - (int) get_option( $lock ) < 60 ) {
					return;
				}
				update_option( $lock, time(), false );
			}
			$order->payment_complete( $id );
			$order->add_order_note( 'Pix confirmado pela Athenys.' );
		} elseif ( 'expired' === $payment['status'] && $order->has_status( array( 'on-hold', 'pending' ) ) ) {
			$order->update_status( 'cancelled', 'O Pix venceu sem pagamento.' );
		}
	}

	private static function order_from_request() {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- a chave do pedido autoriza a consulta.
		$id    = isset( $_GET['order'] ) ? absint( $_GET['order'] ) : 0;
		$key   = isset( $_GET['key'] ) ? sanitize_text_field( wp_unslash( $_GET['key'] ) ) : '';
		// phpcs:enable
		$order = $id ? wc_get_order( $id ) : null;
		return $order instanceof WC_Order && $key && hash_equals( $order->get_order_key(), $key ) ? $order : null;
	}

	/** Aviso da Athenys sobre a cobrança deste pedido. */
	public static function postback() {
		$order = self::order_from_request();
		if ( ! $order ) {
			status_header( 404 );
			exit;
		}
		self::sync( $order );
		self::check_old( $order );
		wp_send_json( array( 'ok' => true ) );
	}

	/** O comprador pode pagar um Pix antigo, de quando o pedido tinha outro total: a loja fica sabendo. */
	private static function check_old( WC_Order $order ) {
		$old     = array_filter( (array) $order->get_meta( self::OLD ) );
		$gateway = self::gateway();
		foreach ( $gateway ? $old : array() as $id ) {
			$payment = $gateway->api()->get_payment( $id );
			if ( ! is_wp_error( $payment ) && 'paid' === $payment['status'] && add_option( 'athenys_paid_' . $id, time(), '', false ) ) {
				$order->add_order_note( 'Um Pix anterior deste pedido, de ' . wp_strip_all_tags( wc_price( $payment['amount_cents'] / 100 ) ) . ', foi pago. Confira antes de enviar.' );
			}
		}
	}

	/** A página do pedido pergunta se o Pix já caiu. */
	public static function status() {
		$order = self::order_from_request();
		if ( ! $order ) {
			wp_send_json( array( 'status' => 'unknown' ), 404 );
		}
		$wait = 'athenys_wait_' . $order->get_id();
		if ( ! $order->is_paid() && ! get_transient( $wait ) ) {
			set_transient( $wait, 1, 4 );
			self::sync( $order );
			$order = wc_get_order( $order->get_id() );
		}
		wp_send_json( array( 'status' => $order->is_paid() ? 'paid' : ( $order->has_status( 'cancelled' ) ? 'expired' : 'pending' ) ) );
	}

	public static function scheduled_check( $order_id ) {
		$order = wc_get_order( $order_id );
		if ( $order instanceof WC_Order ) {
			self::sync( $order );
		}
	}

	public static function render( $order_id ) {
		static $shown = false;
		$order = wc_get_order( $order_id );
		if ( $shown || ! $order instanceof WC_Order || 'athenys_pix' !== $order->get_payment_method() || ! $order->get_meta( self::CODE ) || ! $order->has_status( array( 'on-hold', 'pending' ) ) ) {
			return;
		}
		$shown = true;
		wp_enqueue_style( 'athenys-pix', plugins_url( 'assets/pix.css', ATHENYS_PAY_FILE ), array(), ATHENYS_PAY_VERSION );
		wp_enqueue_script( 'athenys-pix', plugins_url( 'assets/pix.js', ATHENYS_PAY_FILE ), array(), ATHENYS_PAY_VERSION, true );
		$status = add_query_arg( array( 'order' => $order->get_id(), 'key' => $order->get_order_key() ), WC_AJAX::get_endpoint( 'athenys_pay_status' ) );
		$qr     = (string) $order->get_meta( self::QR );
		?>
		<section class="athenys-pix" data-status="<?php echo esc_url( $status ); ?>" data-expires="<?php echo esc_attr( $order->get_meta( self::EXPIRES ) ); ?>">
			<header>
				<h2>Agora é só pagar o Pix</h2>
				<p>Seu pedido está reservado por <b data-clock>&nbsp;</b></p>
			</header>
			<div class="athenys-pix-body">
				<?php if ( $qr ) : ?>
					<img src="<?php echo esc_attr( 'data:image/svg+xml;base64,' . base64_encode( $qr ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions ?>" width="220" height="220" alt="QR Code do Pix">
				<?php endif; ?>
				<div>
					<strong><?php echo wp_kses_post( wc_price( $order->get_total() ) ); ?></strong>
					<ol>
						<li>Abra o app do seu banco e escolha Pix.</li>
						<li>Escaneie o QR Code ou cole o código.</li>
						<li>Confirme. Esta página muda sozinha.</li>
					</ol>
					<code><?php echo esc_html( $order->get_meta( self::CODE ) ); ?></code>
					<button type="button" class="button alt wp-element-button" data-copy>Copiar código Pix</button>
				</div>
			</div>
			<p class="athenys-pix-wait" role="status"><i aria-hidden="true"></i> <span data-message>Aguardando o pagamento</span></p>
			<div class="athenys-pix-done" hidden>
				<svg viewBox="0 0 52 52" width="64" height="64" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="m15 27 8 8 15-17"/></svg>
				<div>
					<h2>Pagamento aprovado</h2>
					<p>Recebemos o seu Pix e o pedido já está confirmado.</p>
				</div>
			</div>
		</section>
		<?php
	}

	/** O e-mail do pedido leva o código, para quem fechou a página. */
	public static function email( $order, $sent_to_admin, $plain_text ) {
		if ( $sent_to_admin || ! $order instanceof WC_Order || 'athenys_pix' !== $order->get_payment_method() || ! $order->has_status( 'on-hold' ) ) {
			return;
		}
		$code = (string) $order->get_meta( self::CODE );
		$link = $order->get_checkout_order_received_url();
		if ( $plain_text ) {
			echo "Pague com este código Pix:\n" . esc_html( $code ) . "\n\nOu abra o QR Code: " . esc_url( $link ) . "\n\n";
			return;
		}
		echo '<p>Pague com este código Pix:</p><p style="word-break:break-all;font-family:monospace;font-size:13px">' . esc_html( $code ) . '</p><p><a href="' . esc_url( $link ) . '">Abrir o QR Code</a></p>';
	}
}
