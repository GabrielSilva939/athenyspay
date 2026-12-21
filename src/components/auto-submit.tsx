'use client';

/** Select que aplica o filtro assim que muda (como na UTMify, sem botão "Aplicar"). */
export function AutoSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

/** Campo de data que aplica o filtro ao mudar. */
export function AutoDate(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input type="date" {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}
