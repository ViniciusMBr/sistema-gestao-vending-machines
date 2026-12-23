/* Aplica o tema (claro/escuro) antes de desenhar a tela, para nao piscar. */
try {
  var tema = localStorage.getItem('vdm-tema') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro');
  document.documentElement.setAttribute('data-tema', tema);
} catch (e) {} // sem localStorage (navegacao restrita): fica o tema claro
