import { Fragment } from 'react';
import { CopyButton } from '@/components/client-ui';

// Ordem: comentário, texto entre aspas (campo quando vem ":" ou "=>" depois), opção do curl, número e palavra da linguagem.
const TOKEN = /(^\s*(?:#|\/\/).*$)|("(?:[^"\\\n]|\\.)*"|'[^'"\n]*')(?=(\s*(?::|=>))?)|(\s-[A-Za-z](?=\s))|(\b\d+\b)|(\b(?:const|await|async|new|return|if|import|from|export|function|true|false|null|curl)\b)/gm;

/** Código com cor nos campos, textos e números. Sem biblioteca: são poucos exemplos, todos nossos. */
export function CodeText({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    const kind = m[1] ? 'c' : m[2] ? (m[3] ? 'k' : 's') : m[4] ? 'o' : m[5] ? 'n' : 'w';
    out.push(<Fragment key={m.index}>{text.slice(at, m.index)}<i className={`t-${kind}`}>{m[0]}</i></Fragment>);
    at = m.index + m[0].length;
  }
  return <pre className="dc-pre">{out}{text.slice(at)}</pre>;
}

export function DocsCode({ title, text }: { title: string; text: string }) {
  return (
    <div className="dc">
      <div className="dc-head"><span>{title}</span><CopyButton text={text} className="dc-copy" /></div>
      <CodeText text={text} />
    </div>
  );
}
