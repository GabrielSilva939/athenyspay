const PATHS = {
  shield: 'M12 21.500s7.500-3.300 7.500-9.500V5.200L12 2.500 4.500 5.200V12c0 6.200 7.500 9.500 7.500 9.500zM8.700 11.800l2.300 2.300 4.300-4.600',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15v2.500',
  truck: 'M2 5.500h12v11H2zM14 9.500h4l3.500 3.500v3.500H14zM6.500 19.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.500 19.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  gift: 'M3.500 8h17v4h-17zM5 12h14v9H5zM12 8v13M12 8S10.500 3 7.800 3 5.500 6.700 12 8zM12 8s1.500-5 4.200-5S18.500 6.700 12 8z',
  box: 'M12 2.500 20.500 7v10L12 21.500 3.500 17V7zM3.500 7 12 11.500 20.500 7M12 11.500v10',
  user: 'M12 11.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.6-4 3.700-6 7.500-6s6.900 2 7.500 6',
  pin: 'M12 21.500s7-6.300 7-11.700a7 7 0 1 0-14 0c0 5.400 7 11.700 7 11.700zM12 12.500a2.600 2.600 0 1 0 0-5.200 2.600 2.600 0 0 0 0 5.200z',
  clock: 'M12 21a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17zM12 8v4.700l3 2',
  tag: 'M3 12.500V3.500h9l9 9-9 9zM7.700 8.200h.01',
  check: 'm5 12.500 4.500 4.500L19 7',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  down: 'm6 9 6 6 6-6',
  pix: 'M12 2.500 21.500 12 12 21.500 2.500 12zM7.200 7.300 12 12l4.800-4.700M7.200 16.700 12 12l4.800 4.700',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, stroke = 1.8 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg className={`px-ic i-${name}`} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Encomenda na cor da loja, no lugar da foto de um produto que ainda não tem nenhuma. */
export function Parcel() {
  return (
    <svg className="px-parcel" viewBox="0 0 80 80" aria-hidden="true">
      <path className="a" d="M40 12 68 25 40 38 12 25z" />
      <path className="b" d="M12 25 40 38v31L12 55z" />
      <path className="c" d="M68 25 40 38v31l28-14z" />
      <path className="t" d="M23 20 51 33v10l6-2.800V30.200L29 17.200z" />
    </svg>
  );
}
