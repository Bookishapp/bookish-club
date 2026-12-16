for (const card of document.querySelectorAll('.scorecard')) {
  const find = selector => card.querySelector(selector);
  const stars = [...card.querySelectorAll('input')];
  function update() {
    const value = Number(find('input:checked')?.value || 0);
    if (!value) return;
    stars.forEach((input, i) => input.closest('label').classList.toggle('filled', i < value));
    // Four fictional readers gave 5, 4, 4, and 3 stars. Only show their aggregate.
    const mean = (16 + value) / 5;
    const favorite = mean >= 4;
    find('.prompt').hidden = true;
    find('.match').hidden = false;
    find('.average').textContent = 'Your club · ' + mean.toFixed(1) + ' ★ from 5 readers';
    find('.romance').hidden = !favorite;
    find('.mystery').hidden = favorite;
    find('.pick h3').textContent = favorite ? 'Funny Story' : 'The God of the Woods';
    find('.pick p').textContent = favorite
      ? 'Clubs that loved Book Lovers also loved this Emily Henry romance.'
      : 'Gone Girl is still a club favorite. Clubs that loved it also loved this mystery by Liz Moore.';
  }
  card.addEventListener('change', update);
  update();
}
