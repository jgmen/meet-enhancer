'use strict';
const tones = {
  blue: { background:'#c2e7ff', foreground:'#17344b', label:'blue' },
  green: { background:'#c4eed0', foreground:'#203c2d', label:'green' },
  purple: { background:'#e9d5ff', foreground:'#392449', label:'purple' },
};
const preview = document.getElementById('preview');
document.querySelectorAll('input[name="tone"]').forEach((input) => {
  input.addEventListener('change', () => {
    const tone = tones[input.value];
    if (!tone || !input.checked) return;
    preview.style.backgroundColor = tone.background;
    preview.style.color = tone.foreground;
    preview.setAttribute('aria-label', `Sample square, ${tone.label}`);
  });
});
