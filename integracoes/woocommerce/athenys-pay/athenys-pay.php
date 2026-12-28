<?php
/**
 * Plugin Name: Athenys Pay para WooCommerce
 * Description: Receba por Pix dentro da sua loja. O comprador não preenche os dados de novo nem sai do site.
 * Version: 0.1.0
 * Requires at least: 6.4
 * Requires PHP: 7.4
 * Requires Plugins: woocommerce
 * Author: Athenys Pay
 * License: GPL-2.0-or-later
 * Text Domain: athenys-pay
 */

defined( 'ABSPATH' ) || exit;

define( 'ATHENYS_PAY_VERSION', '0.1.0' );
define( 'ATHENYS_PAY_FILE', __FILE__ );
define( 'ATHENYS_PAY_DIR', plugin_dir_path( __FILE__ ) );
// Endereço da Athenys. Pode ser trocado no wp-config.php para testes.
defined( 'ATHENYS_PAY_URL' ) || define( 'ATHENYS_PAY_URL', 'https://athenyspay.vercel.app' );

add_action(
	'before_woocommerce_init',
	function () {
		if ( class_exists( '\Automattic\WooCommerce\Utilities\FeaturesUtil' ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', ATHENYS_PAY_FILE, true );
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', ATHENYS_PAY_FILE, true );
		}
	}
);

add_action(
	'plugins_loaded',
	function () {
		if ( ! class_exists( 'WC_Payment_Gateway' ) ) {
			return;
		}
		require_once ATHENYS_PAY_DIR . 'includes/class-athenys-pay-api.php';
		require_once ATHENYS_PAY_DIR . 'includes/class-athenys-pay-gateway.php';
		require_once ATHENYS_PAY_DIR . 'includes/class-athenys-pay-orders.php';
		Athenys_Pay_Orders::init();
	}
);

add_filter(
	'woocommerce_payment_gateways',
	function ( $gateways ) {
		$gateways[] = 'Athenys_Pay_Gateway';
		return $gateways;
	}
);

// Finalização de compra em blocos, a padrão das lojas novas.
add_action(
	'woocommerce_blocks_payment_method_type_registration',
	function ( $registry ) {
		require_once ATHENYS_PAY_DIR . 'includes/class-athenys-pay-blocks.php';
		$registry->register( new Athenys_Pay_Blocks() );
	}
);

add_filter(
	'plugin_action_links_' . plugin_basename( __FILE__ ),
	function ( $links ) {
		$url = admin_url( 'admin.php?page=wc-settings&tab=checkout&section=athenys_pix' );
		array_unshift( $links, '<a href="' . esc_url( $url ) . '">Configurar</a>' );
		return $links;
	}
);
