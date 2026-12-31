# Athenys Pay

Site, painel do seller, checkout e painel da equipe (`/hub`), em Next.js.

## Como publicar

O site é publicado sozinho pela Vercel a cada mudança que entra no branch `main`. **Não publique direto do computador** (`vercel deploy`): uma cópia antiga apaga do ar tudo o que entrou depois dela.

1. Antes de mexer, traga a versão atual: `git checkout main && git pull`.
2. Crie um branch: `git checkout -b minha-mudanca`.
3. Confira: `npm install`, `npm run typecheck`, `npm test` e `npm run build`.
4. Envie o branch e abra um pull request para `main`. Quando ele entra, o site atualiza em cerca de 4 minutos.

Senhas, tokens e chaves nunca entram no código. Elas ficam nas variáveis de ambiente da Vercel. Os nomes estão em `.env.example`.
