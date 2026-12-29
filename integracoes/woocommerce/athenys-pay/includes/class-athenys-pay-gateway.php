<?php
defined( 'ABSPATH' ) || exit;

/** Pix da Athenys como forma de pagamento. Usa os dados que a loja já pediu na finalização da compra. */
class Athenys_Pay_Gateway extends WC_Payment_Gateway {

	public function __construct() {
		$this->id                 = 'athenys_pix';
		$this->method_title       = 'Pix · Athenys Pay';
		$this->method_description = 'O QR Code aparece na página do pedido, dentro da loja, e o pedido é confirmado sozinho quando o Pix cai.';
		$this->has_fields         = false;
		$this->supports           = array( 'products' );
		$this->icon               = plugins_url( 'assets/pix.svg', ATHENYS_PAY_FILE );

		$this->init_form_fields();
		$this->init_settings();
		$this->title       = $this->get_option( 'title' );
		$this->description = $this->get_option( 'description' );

		add_action( 'woocommerce_update_options_payment_gateways_' . $this->id, array( $this, 'process_admin_options' ) );
	}

	public function init_form_fields() {
		$this->form_fields = array(
			'enabled'     => array(
				'title'   => 'Ativar',
				'type'    => 'checkbox',
				'label'   => 'Receber por Pix com a Athenys',
				'default' => 'no',
			),
			'api_key'     => array(
				'title'       => 'Chave da Athenys',
				'type'        => 'password',
				'description' => 'No painel da Athenys, em Chaves de API, crie uma chave com o escopo de cobranças.',
				'default'     => '',
			),
			'title'       => array(
				'title'   => 'Nome para o comprador',
				'type'    => 'text',
				'default' => 'Pix',
			),
			'description' => array(
				'title'   => 'Texto para o comprador',
				'type'    => 'textarea',
				'default' => 'O QR Code aparece na próxima tela. A confirmação leva poucos segundos.',
			),
		);
	}

	/** O Pix só existe em reais. Sem a chave, o comprador não vê a opção. */
	public function is_available() {
		return parent::is_available() && 'BRL' === get_woocommerce_currency() && '' !== trim( (string) $this->get_option( 'api_key' ) );
	}

	public function api() {
		return new Athenys_Pay_API( $this->get_option( 'api_key' ) );
	}

	public function process_payment( $order_id ) {
		$order  = wc_get_order( $order_id );
		$result = Athenys_Pay_Orders::ensure_payment( $order, $this->api() );
		if ( is_wp_error( $result ) ) {
			wc_get_logger()->error( $result->get_error_message(), array( 'source' => 'athenys-pay', 'order' => $order_id ) );
			wc_add_notice( 'Não conseguimos gerar o Pix agora. Tente de novo em alguns instantes.', 'error' );
			return array( 'result' => 'failure' );
		}
		if ( ! $order->has_status( 'on-hold' ) ) {
			$order->update_status( 'on-hold', 'Pix gerado. Aguardando o pagamento.' );
		}
		if ( WC()->cart ) {
			WC()->cart->empty_cart();
		}
		return array(
			'result'   => 'success',
			'redirect' => $this->get_return_url( $order ),
		);
	}
}
