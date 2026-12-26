import { moveItemAction } from '@/app/dashboard/produtos/[id]/membros/actions';

/** Setas para mudar a ordem de um módulo ou de uma aula. */
export function MoveButtons({ productId, kind, id, name, first, last }: { productId: string; kind: 'module' | 'lesson'; id: string; name: string; first: boolean; last: boolean }) {
  return (
    <form action={moveItemAction} className="ma-move">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="itemId" value={id} />
      <button type="submit" name="dir" value="up" disabled={first} aria-label={`Subir ${name}`}>▲</button>
      <button type="submit" name="dir" value="down" disabled={last} aria-label={`Descer ${name}`}>▼</button>
    </form>
  );
}
