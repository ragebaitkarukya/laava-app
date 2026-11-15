/* The extension's popup: whether AskLaava is connected, and the place to type its code once. */

const state = document.getElementById('state');
const pairing = document.getElementById('pairing');
const form = document.getElementById('form');
const code = document.getElementById('code');
const go = document.getElementById('go');
const error = document.getElementById('error');
const again = document.getElementById('again');
let wantsCode = false;

function show({ paired, connected }) {
  state.classList.toggle('good', connected);
  state.textContent = connected
    ? 'Connected. AskLaava searches and reads pages in this Chrome for its research.'
    : paired
      ? 'Paired. It connects by itself whenever AskLaava is running.'
      : 'Not connected to AskLaava yet.';
  const asking = !paired || wantsCode;
  if (asking && pairing.hidden) setTimeout(() => code.focus(), 0);
  pairing.hidden = !asking;
  again.hidden = asking;
}

async function refresh() {
  try {
    show(await chrome.runtime.sendMessage({ type: 'status' }));
  } catch {
    state.textContent = 'Starting…';
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  go.disabled = true;
  go.textContent = 'Connecting…';
  try {
    const answer = await chrome.runtime.sendMessage({ type: 'pair', code: code.value });
    if (answer && answer.ok) {
      wantsCode = false;
      code.value = '';
    } else {
      error.textContent = (answer && answer.error) || 'That did not work. Try again.';
    }
  } finally {
    go.disabled = false;
    go.textContent = 'Connect';
    void refresh();
  }
});

again.addEventListener('click', () => {
  wantsCode = true;
  void refresh();
});

void refresh();
setInterval(refresh, 1000);
