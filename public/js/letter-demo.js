(() => {
  const dialog = document.getElementById('post');
  if (!dialog) return;
  const find = selector => dialog.querySelector(selector);
  const sticker = document.querySelector('.stuck');
  const hint = document.querySelector('.try-mail');
  const initial = { src: sticker.src, alt: sticker.alt, hint: hint.innerHTML };
  function reset() {
    find('.opened').hidden = true;
    find('.locked').hidden = false;
    find('.again').hidden = true;
    sticker.src = initial.src;
    sticker.alt = initial.alt;
    hint.innerHTML = initial.hint;
    find('.respond').textContent = 'Pick a Lunair sticker to reply.';
  }
  document.querySelectorAll('.mail,.try-mail').forEach(button => button.addEventListener('click', () => dialog.showModal()));
  find('.dismiss').onclick = () => dialog.close();
  find('.unlock').onclick = () => {
    find('.locked').hidden = true;
    find('.opened').hidden = false;
    find('.reactions button').focus({preventScroll:true});
  };
  find('.again').onclick = () => { reset(); dialog.close(); };
  dialog.querySelectorAll('.reactions button').forEach(button => {
    button.onclick = () => {
      const img = button.querySelector('img');
      sticker.src = img.src;
      sticker.alt = img.alt;
      hint.textContent = 'Your reply · ' + img.alt + '   ↗';
      find('.again').hidden = false;
      find('.respond').textContent = 'Try a different sticker.';
      dialog.close();
    };
  });
})();
