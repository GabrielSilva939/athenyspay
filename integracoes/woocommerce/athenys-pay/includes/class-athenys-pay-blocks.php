<?php
defined( 'ABSPATH' ) || exit;

use Automattic\WooCommerce\Blocks\Payments\Integrations\AbstractPaymentMethodType;

/** Mostra o Pix na finalização de compra em blocos. */
final class Athenys_Pay_Blocks extends AbstractPaymentMethodType {

	protected $name = 'athenys_pix';

	public function initialize() {
		$this->settings = get_option( 'woocommerce_athenys_pix_settings', array() );
	}

	public function is_active() {
		$all = WC()->payment_gateways()->payment_gateways();
		return isset( $all[ $this->name ] ) && $all[ $this->name ]->is_available();
	}

	public function get_payment_method_script_handles() {
		wp_register_script( 'athenys-pix-blocks', plugins_url( 'assets/blocks.js', ATHENYS_PAY_FILE ), array( 'wc-blocks-registry', 'wc-settings', 'wp-element', 'wp-html-entities' ), ATHENYS_PAY_VERSION, true );
		return array( 'athenys-pix-blocks' );
	}

	public function get_payment_method_data() {
		return array(
			'title'       => $this->get_setting( 'title', 'Pix' ),
			'description' => $this->get_setting( 'description', '' ),
			'icon'        => plugins_url( 'assets/pix.svg', ATHENYS_PAY_FILE ),
			'supports'    => array( 'products' ),
		);
	}
}
