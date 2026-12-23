/* Mostra o resultado quando todos os testes (inclusive os assincronos) terminarem. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const { resultados } = V.testes;

  function mostrar() {
    const ok = resultados.filter((r) => r.ok).length;
    document.getElementById('resumo').textContent = `${ok} de ${resultados.length} testes aprovados`;
    document.getElementById('resumo').className = ok === resultados.length ? 'ok' : 'falha';
    document.getElementById('lista').innerHTML = resultados.map((r) => `<li class="${r.ok ? 'ok' : 'falha'}">${r.ok ? '✔' : '✘'} ${U.esc(r.nome)}${r.msg ? `<br><small>${U.esc(r.msg)}</small>` : ''}</li>`).join('');
    document.title = (ok === resultados.length ? 'OK ' : 'FALHA ') + document.title;
    console.log(`RESULTADO DOS TESTES: ${ok} de ${resultados.length} aprovados`);
    ST.limpar();
  }

  V.testes.pronto.finally(mostrar);
})(window.VDM);
