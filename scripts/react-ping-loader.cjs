/**
 * O React que vem dentro do Next 15.5 às vezes perde o aviso de que os dados chegaram: a pessoa clica na aba, a resposta vem
 * e a tela não troca até o próximo clique (react/react#37830). Já está corrigido no React 19.3; aqui vai a mesma correção.
 * Quando o Next vier com ela, este arquivo e a regra em next.config.mjs podem sair.
 */
const BROKEN = '? 0 === (executionContext & 2) && prepareFreshStack(root, 0)\n      : (workInProgressRootPingedLanes |= pingedLanes)';
const FIXED = '? 0 === (executionContext & 2)\n        ? prepareFreshStack(root, 0)\n        : (workInProgressRootPingedLanes |= pingedLanes)\n      : (workInProgressRootPingedLanes |= pingedLanes)';

module.exports = function reactPing(source) {
  if (source.includes(FIXED)) return source;
  const parts = source.split(BROKEN);
  if (parts.length !== 2) throw new Error('Correção do React (scripts/react-ping-loader.cjs) não encontrou o trecho esperado. O Next mudou de versão? Veja se a correção já veio nele.');
  return parts.join(FIXED);
};
