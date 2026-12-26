import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SubmitButton } from '@/components/client-ui';
import { ConfirmSubmit } from '@/components/confirm-submit';
import { MaterialForm } from '@/components/produto/material-form';
import { Flash } from '@/components/ui';
import { getContent, getLesson, listMaterials } from '@/lib/domain/area';
import { lessonVideo } from '@/lib/lesson-video';
import { loadProduct } from '../../../load';
import { deleteLessonAction, deleteMaterialAction, updateLessonAction } from '../../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Editar aula' };

export default async function LessonEditor({ params, searchParams }: { params: Promise<{ id: string; lessonId: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id, lessonId } = await params;
  const sp = await searchParams;
  const { product, base } = await loadProduct(id);
  const [lesson, modules, materials] = await Promise.all([getLesson(product.id, lessonId), getContent(product.id), listMaterials(lessonId)]);
  if (!lesson) notFound();
  const video = lessonVideo(lesson.video_url);
  const ids = { productId: product.id, lessonId };

  return (
    <>
      <div className="spread">
        <Link className="ed-back" href={`${base}/membros`}>← Todas as aulas</Link>
        <a className="small" href={`/aluno/curso/${product.id}/aula/${lessonId}`} target="_blank" rel="noreferrer">Ver esta aula como aluno</a>
      </div>
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="ma-editor">
        <form action={updateLessonAction}>
          <input type="hidden" name="productId" value={product.id} />
          <input type="hidden" name="lessonId" value={lessonId} />
          <label>Nome da aula<input name="title" required minLength={2} maxLength={120} defaultValue={lesson.title} /></label>
          <label>
            Link do vídeo (opcional)
            <input name="videoUrl" type="url" maxLength={500} defaultValue={lesson.video_url ?? ''} placeholder="https://vimeo.com/..." />
            <span className="small muted">YouTube, Vimeo, Google Drive, Panda Video, Bunny ou arquivo .mp4. Para o vídeo não ser achado fora daqui, deixe como não listado na plataforma dele. Subir o vídeo direto na Athenys: em breve.</span>
          </label>
          {video ? <div className="ma-video">{video.type === 'iframe' ? <iframe src={video.src} title="Prévia do vídeo" allowFullScreen loading="lazy" /> : <video src={video.src} controls preload="metadata" />}</div> : null}
          <label>Texto da aula (opcional)<textarea name="body" rows={8} maxLength={20000} defaultValue={lesson.body ?? ''} placeholder="Explicações, passo a passo, links. Endereços com https:// viram links." /></label>
          <div className="form-row">
            <label>Módulo<select name="moduleId" defaultValue={lesson.module_id}>{modules.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
            <label>Liberar quantos dias após a compra<input name="releaseDays" type="number" min={0} max={365} defaultValue={lesson.release_days} /></label>
          </div>
          <label className="toggle-row"><span><strong>Publicada</strong><small>Desligada, a aula fica em rascunho e o aluno não vê.</small></span><input type="checkbox" name="published" defaultChecked={!!lesson.published} /></label>
          <SubmitButton pendingLabel="Salvando…">Salvar aula</SubmitButton>
        </form>

        <div>
          <h3>Materiais</h3>
          {materials.length === 0 ? <p className="small muted">E-book, planilha, modelo: o que o aluno pode baixar ou abrir.</p> : null}
          {materials.map((m) => (
            <div className="ma-file" key={m.id}>
              <div><strong>{m.title}</strong><small>{m.url ?? m.filename}</small></div>
              <ConfirmSubmit action={deleteMaterialAction} fields={{ ...ids, materialId: m.id }} label="Excluir" question={`Excluir "${m.title}"? Os alunos deixam de ver na hora.`} confirm="Sim, excluir" pendingLabel="Excluindo…" />
            </div>
          ))}
          <MaterialForm key={materials.length} {...ids} />
          <div className="ma-danger">
            <ConfirmSubmit action={deleteLessonAction} fields={ids} label="Excluir aula" question="Excluir esta aula, os materiais e o progresso dos alunos nela? Não dá para desfazer." confirm="Sim, excluir aula" pendingLabel="Excluindo…" />
          </div>
        </div>
      </div>
    </>
  );
}
