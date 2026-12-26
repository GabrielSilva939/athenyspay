import Link from 'next/link';
import { SubmitButton } from '@/components/client-ui';
import { ConfirmSubmit } from '@/components/confirm-submit';
import { FormSwitch } from '@/components/link-switch';
import { ImagePicker } from '@/components/produto/image-picker';
import { MoveButtons } from '@/components/produto/move-buttons';
import { Flash } from '@/components/ui';
import { getContent } from '@/lib/domain/area';
import { lessonVideo } from '@/lib/lesson-video';
import { loadProduct } from '../load';
import { createLessonAction, createModuleAction, deleteModuleAction, togglePublishedAction, updateModuleAction } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Aulas' };

export default async function AreaContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, base } = await loadProduct(id);
  const modules = await getContent(product.id);
  const lessons = modules.flatMap((m) => m.lessons);
  const drafts = lessons.filter((l) => !l.published).length;

  return (
    <>
      <Flash ok={sp.ok} erro={sp.erro} />
      {modules.length === 0 ? (
        <div className="ma-start">
          <h3>Comece pelo primeiro módulo</h3>
          <p className="small muted">Um módulo junta as aulas de um assunto. Se o seu produto é um e-book ou um só arquivo, crie um módulo com uma aula e coloque o arquivo em Materiais.</p>
        </div>
      ) : (
        <p className="small muted">
          {modules.length} {modules.length === 1 ? 'módulo' : 'módulos'}, {lessons.length} {lessons.length === 1 ? 'aula' : 'aulas'}
          {drafts ? `, ${drafts} em rascunho (o aluno ainda não vê)` : ''}.
        </p>
      )}

      {modules.map((m, i) => (
        <section className="ma-module" key={m.id} aria-label={m.title}>
          <header>
            <MoveButtons productId={product.id} kind="module" id={m.id} name={m.title} first={i === 0} last={i === modules.length - 1} />
            {m.cover_url ? <img src={m.cover_url} alt="" /> : null}
            <h3>{m.title}</h3>
          </header>
          {m.lessons.map((l, j) => (
            <div className="ma-lesson" key={l.id}>
              <MoveButtons productId={product.id} kind="lesson" id={l.id} name={l.title} first={j === 0} last={j === m.lessons.length - 1} />
              <Link href={`${base}/membros/aula/${l.id}`}>{l.title}</Link>
              <small>{[lessonVideo(l.video_url) ? 'Com vídeo' : 'Sem vídeo', l.release_days ? `abre após ${l.release_days} ${l.release_days === 1 ? 'dia' : 'dias'}` : ''].filter(Boolean).join(', ')}</small>
              <form action={togglePublishedAction}>
                <input type="hidden" name="productId" value={product.id} />
                <input type="hidden" name="lessonId" value={l.id} />
                <input type="hidden" name="published" value={l.published ? '1' : '0'} />
                <FormSwitch active={!!l.published} onLabel="Publicada" offLabel="Rascunho" onTitle="Voltar para rascunho" offTitle="Publicar" />
              </form>
            </div>
          ))}
          <form action={createLessonAction} className="ma-add">
            <input type="hidden" name="productId" value={product.id} />
            <input type="hidden" name="moduleId" value={m.id} />
            <input name="title" required minLength={2} maxLength={120} placeholder="Nome da nova aula" aria-label={`Nova aula em ${m.title}`} />
            <SubmitButton className="btn" pendingLabel="Criando…">Adicionar aula</SubmitButton>
          </form>
          <details className="ma-edit">
            <summary>Editar módulo</summary>
            <form action={updateModuleAction}>
              <input type="hidden" name="productId" value={product.id} />
              <input type="hidden" name="moduleId" value={m.id} />
              <label>Nome do módulo<input name="title" required minLength={2} maxLength={120} defaultValue={m.title} /></label>
              <div className="ma-cover"><span className="small muted">Capa (opcional)</span><ImagePicker current={m.cover_url} allowRemove alt="Capa do módulo" hint="em pé, 3 por 4" ratio="3 / 4" max={900} /></div>
              <SubmitButton pendingLabel="Salvando…">Salvar módulo</SubmitButton>
            </form>
            {m.lessons.length === 0 ? (
              <ConfirmSubmit action={deleteModuleAction} fields={{ productId: product.id, moduleId: m.id }} label="Excluir módulo" question={`Excluir o módulo "${m.title}"?`} confirm="Sim, excluir" pendingLabel="Excluindo…" />
            ) : null}
          </details>
        </section>
      ))}

      <form action={createModuleAction} className="ma-add ma-new">
        <input type="hidden" name="productId" value={product.id} />
        <input name="title" required minLength={2} maxLength={120} placeholder={modules.length ? 'Nome do novo módulo' : 'Ex.: Boas-vindas'} aria-label="Nome do novo módulo" />
        <SubmitButton pendingLabel="Criando…">Criar módulo</SubmitButton>
      </form>
    </>
  );
}
