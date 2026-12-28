( function () {
	const data = window.wc.wcSettings.getSetting( 'athenys_pix_data', {} );
	const h = window.wp.element.createElement;
	const text = window.wp.htmlEntities.decodeEntities;
	const title = text( data.title || 'Pix' );
	const Content = () => text( data.description || '' );
	const Label = () =>
		h( 'span', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, h( 'img', { src: data.icon, alt: '', width: 22, height: 22 } ), title );

	window.wc.wcBlocksRegistry.registerPaymentMethod( {
		name: 'athenys_pix',
		label: h( Label ),
		ariaLabel: title,
		content: h( Content ),
		edit: h( Content ),
		canMakePayment: () => true,
		supports: { features: data.supports || [ 'products' ] },
	} );
} )();
