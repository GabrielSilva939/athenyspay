import Form from 'next/form';
import { SubmitButton } from '@/components/client-ui';
import { Flash } from '@/components/ui';
import { getContent } from '@/lib/domain/area';
import { buyersWithoutAccess, listStudents, type EnrollmentStatus } from '@/lib/domain/students';
import { formatDateTime } from '@/lib/util';
import { loadProduct } from '../../load';
import { addStudentAction, releasePastBuyersAction, resendInviteAction, toggleStudentAction } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Alunos' };

const STATUS: Record<EnrollmentStatus, { label: string; cls: string }> = {
  active: { label: 'Liberado', cls: 'badge-success' },
  blocked: { label: 'Bloqueado', cls: 'badge-danger' },
  refunded: { label: 'Reembolsado', cls: '' },
};

export default async function AreaStudents({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string; q?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product } = await loadProduct(id);
  const q = (sp.q ?? '').trim().slice(0, 100);
  const [{ rows, total }, content, waiting] = await Promise.all([listStudents(product.id, q), getContent(product.id, true), buyersWithoutAccess(product)]);
  const lessons = content.reduce((n, m) => n + m.lessons.length, 0);
  const hidden = <input type="hidden" name="productId" value={product.id} />;

  return (
    <>
      <Flash ok={sp.ok} erro={sp.erro} />
      {waiting.length ? (
        <form action={releasePastBuyersAction} className="ma-waiting">
          {hidden}
          <p><strong>{waiting.length} {waiting.length === 1 ? 'comprador antigo ainda não tem' : 'compradores antigos ainda não têm'} acesso.</strong> Compraram antes de a área existir. Ao liberar, cada um recebe o acesso por e-mail.</p>
          <SubmitButton pendingLabel="Liberando…">Liberar e avisar</SubmitButton>
        </form>
      ) : null}

      <div className="spread ma-students-top">
        <p className="small muted">{total} {total === 1 ? 'aluno com acesso' : 'alunos com acesso'}. Quem compra entra sozinho nesta lista.</p>
        <Form key={q} action={`/dashboard/produtos/${product.id}/membros/alunos`} className="lk-search"><input name="q" type="search" defaultValue={q} placeholder="Buscar por nome ou e-mail" aria-label="Buscar aluno" /></Form>
      </div>

      {rows.length === 0 ? (
        <p className="ma-none">{q ? 'Nenhum aluno encontrado.' : 'Ainda não há alunos.'}</p>
      ) : (
        <div className="ma-students">
          {rows.map((s) => (
            <div className="ma-student" key={s.id}>
              <div className="ma-who"><strong>{s.name}</strong><small>{s.email}</small></div>
              <div className="ma-prog">
                <div className="pd-progress" role="progressbar" aria-valuenow={lessons ? Math.round((s.done / lessons) * 100) : 0} aria-valuemin={0} aria-valuemax={100} aria-label={`Progresso de ${s.name}`}><i style={{ width: `${lessons ? Math.min(100, (s.done / lessons) * 100) : 0}%` }} /></div>
                <small>{s.done} de {lessons} aulas</small>
              </div>
              <small className="ma-seen">{s.last_seen_at ? `Última aula em ${formatDateTime(s.last_seen_at)}` : 'Ainda não abriu nenhuma aula'}</small>
              <span className={`badge ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
              <div className="ma-acts">
                {s.status === 'active' ? <form action={resendInviteAction}>{hidden}<input type="hidden" name="enrollmentId" value={s.id} /><SubmitButton className="btn-sm" pendingLabel="Enviando…">Reenviar acesso</SubmitButton></form> : null}
                <form action={toggleStudentAction}>{hidden}<input type="hidden" name="enrollmentId" value={s.id} /><input type="hidden" name="status" value={s.status} /><SubmitButton className={`btn-sm${s.status === 'active' ? ' btn-danger' : ''}`} pendingLabel="Salvando…">{s.status === 'active' ? 'Bloquear' : 'Liberar'}</SubmitButton></form>
              </div>
            </div>
          ))}
        </div>
      )}

      <form action={addStudentAction} className="ma-invite">
        {hidden}
        <h3>Liberar para alguém sem compra</h3>
        <p className="small muted">Bônus, equipe ou venda feita por fora. A pessoa recebe o acesso por e-mail.</p>
        <div>
          <label>Nome<input name="name" required maxLength={120} /></label>
          <label>E-mail<input name="email" type="email" required maxLength={200} /></label>
          <SubmitButton className="btn" pendingLabel="Liberando…">Liberar acesso</SubmitButton>
        </div>
      </form>
    </>
  );
}
