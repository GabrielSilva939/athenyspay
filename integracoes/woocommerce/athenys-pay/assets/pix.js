( function () {
	const box = document.querySelector( '.athenys-pix' );
	if ( ! box ) return;
	const message = box.querySelector( '[data-message]' );
	const clock = box.querySelector( '[data-clock]' );
	const copy = box.querySelector( '[data-copy]' );
	const ends = Date.parse( box.dataset.expires );
	let done = false;

	function tick() {
		const left = Math.max( 0, Math.round( ( ends - Date.now() ) / 1000 ) );
		clock.textContent = String( Math.floor( left / 60 ) ).padStart( 2, '0' ) + ':' + String( left % 60 ).padStart( 2, '0' );
	}
	tick();
	const timer = setInterval( tick, 1000 );

	copy.addEventListener( 'click', async () => {
		const code = box.querySelector( 'code' );
		try {
			await navigator.clipboard.writeText( code.textContent.trim() );
			copy.textContent = 'Código copiado';
			setTimeout( () => ( copy.textContent = 'Copiar código Pix' ), 2500 );
		} catch ( e ) {
			// Sem permissão para copiar: deixa o código selecionado.
			const range = document.createRange();
			range.selectNodeContents( code );
			getSelection().removeAllRanges();
			getSelection().addRange( range );
		}
	} );

	function finish( state, text ) {
		done = true;
		clearInterval( timer );
		box.classList.add( state );
		message.textContent = text;
	}

	async function check() {
		if ( done ) return;
		if ( ! document.hidden ) {
			try {
				const { status } = await ( await fetch( box.dataset.status, { cache: 'no-store' } ) ).json();
				if ( status === 'paid' ) {
					finish( 'paid', 'Pagamento aprovado' );
					box.querySelector( '.athenys-pix-done' ).hidden = false;
					box.scrollIntoView( { behavior: 'smooth', block: 'center' } );
					return;
				}
				if ( status === 'expired' ) return finish( 'expired', 'Este Pix venceu. Faça o pedido de novo para gerar outro.' );
			} catch ( e ) {
				// Sem internet por um instante: tenta na próxima.
			}
		}
		setTimeout( check, 5000 );
	}
	setTimeout( check, 5000 );
} )();
