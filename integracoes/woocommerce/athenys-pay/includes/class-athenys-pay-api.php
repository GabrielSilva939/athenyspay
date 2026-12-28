<?php
defined( 'ABSPATH' ) || exit;

/** Conversa com a API da Athenys. A chave nunca sai do servidor da loja. */
class Athenys_Pay_API {

	/** @var string */
	private $key;

	public function __construct( $key ) {
		$this->key = trim( (string) $key );
	}

	/**
	 * Cria a cobrança. A chave de repetição evita dois Pix para o mesmo pedido.
	 *
	 * @return array|WP_Error
	 */
	public function create_payment( array $body, $idempotency_key ) {
		return $this->request( 'POST', '/payments', $body, array( 'Idempotency-Key' => $idempotency_key ) );
	}

	/** @return array|WP_Error */
	public function get_payment( $id ) {
		return $this->request( 'GET', '/payments/' . rawurlencode( $id ) );
	}

	private function request( $method, $path, $body = null, array $headers = array() ) {
		if ( '' === $this->key ) {
			return new WP_Error( 'athenys_no_key', 'A loja ainda não está conectada à Athenys.' );
		}
		$response = wp_remote_request(
			untrailingslashit( ATHENYS_PAY_URL ) . '/api/v1' . $path,
			array(
				'method'  => $method,
				'timeout' => 20,
				'headers' => array_merge(
					array(
						'Authorization' => 'Bearer ' . $this->key,
						'Content-Type'  => 'application/json',
						'Accept'        => 'application/json',
						'User-Agent'    => 'AthenysPay-WooCommerce/' . ATHENYS_PAY_VERSION,
					),
					$headers
				),
				'body'    => null === $body ? null : wp_json_encode( $body ),
			)
		);
		if ( is_wp_error( $response ) ) {
			return $response;
		}
		$status = (int) wp_remote_retrieve_response_code( $response );
		$data   = json_decode( wp_remote_retrieve_body( $response ), true );
		if ( $status < 200 || $status > 299 || ! is_array( $data ) ) {
			$message = is_array( $data ) && isset( $data['error']['message'] ) ? (string) $data['error']['message'] : 'A Athenys respondeu com o código ' . $status . '.';
			return new WP_Error( 'athenys_http_' . $status, $message );
		}
		return $data;
	}
}
