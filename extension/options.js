// Settings page (options.html, opened from the popup's Settings button or chrome://extensions).
// Every change is saved at once in chrome.storage.local, under the same keys the rest of the
// extension reads, and Meet tabs follow them live:
//   meetMode          'auto' | 'off'          Meet Enhancer in meetings (meet-mode.js)
//   meetLightTheme    boolean                  theme.js
//   meetAutoRecord    boolean                  record when someone else joins (meet-auto-record.js)
//   meetAutoRecordKind 'audio' | 'video'       what that recording has
//   meetE2eeStart     'auto' | 'ask' | 'manual' how encryption starts (meet-e2ee-ui.js, meet-full-offer.js)
//   meetFollowCanvas  boolean                  open the Canvas together
//   meetRoomAutoKnock boolean                  only without an access key (older rooms flow)
//   meetCaptions      { provider: 'meet' | 'enhancer' }   meet-captions.js
//   meetTranscription { provider, model, language, mic }  meet-transcript-ui.js
//   peAutoMeeting, peShareControls            page editor (background.js)
import { PROVIDERS, LANGUAGES } from './transcribe/providers.js';

const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
const defaults = globalThis.MEET_ROOM_CONFIG || {};
// Meet's language when a Meet tab has been opened (content.js keeps it), else the browser's.
const { meetUiLanguage } = await store.get('meetUiLanguage');
const PT = /^pt(?:-|$)/i.test(meetUiLanguage || navigator.language);
const tr = (en, pt) => (PT ? pt : en);

// ---- Texts: English in the page, Portuguese here ----
const PORTUGUESE = {
  pageTitle: 'Configurações do Meet Enhancer', title: 'Configurações', sections: 'Seções',
  general: 'Geral', encryption: 'Criptografia', captions: 'Legendas e transcrição', editor: 'Editor de páginas', about: 'Sobre',
  enabledTitle: 'Usar o Meet Enhancer nas reuniões',
  enabledHelp: 'Desligado: as reuniões ficam como o Google Meet normal, sem nada do Meet Enhancer. O editor de páginas continua funcionando nos outros sites.',
  lightTitle: 'Tema claro', lightHelp: 'Cores claras no Google Meet, nas janelas do Meet Enhancer, no Canvas e nesta página.',
  meetingStart: 'Ao começar a reunião',
  autoRecordOff: 'O Meet Enhancer está desligado nas reuniões (Geral), então nada é gravado.',
  autoRecordTitle: 'Começar a gravar',
  autoRecordHelp: 'Assim que outra pessoa estiver na chamada, uma vez por reunião. As gravações ficam neste computador. Sempre avise a todos que estão sendo gravados.',
  autoRecordKind: 'O que gravar',
  autoRecordAudio: 'Só áudio, começa sozinho', autoRecordAudioHelp: 'Não precisa clicar em nada. Um arquivo por pessoa, um do seu microfone e um do som das telas compartilhadas.',
  autoRecordVideo: 'Com vídeo, um clique', autoRecordVideoHelp: 'Um aviso pergunta “Gravar esta reunião?”. Depois você escolhe a aba do Meet, porque o Chrome exige. A tela e as vozes de todos ficam num arquivo só.',
  encryptionLead: 'A criptografia de ponta a ponta tranca o áudio, o vídeo e o chat da chamada no seu computador antes de saírem dele: os servidores do Google só levam o que ninguém consegue ler. Funciona entre pessoas que têm o Meet Enhancer.',
  encryptionOff: 'O Meet Enhancer está desligado nas reuniões (Geral), então a chamada nunca é criptografada.',
  startTitle: 'Como a criptografia começa',
  startAuto: 'Automaticamente', recommended: 'Recomendado',
  startAutoHelp: 'Quando a primeira pessoa que entra também tem o Meet Enhancer, a chamada se criptografa sozinha, sem perguntar.',
  startAsk: 'Perguntar antes', startAskHelp: 'Aparece uma pergunta no começo da chamada. Começa quando vocês dois aceitam.',
  startManual: 'Só quando eu ativar', startManualHelp: 'Nada é oferecido. Ative em Ferramentas da reunião → Criptografia.',
  goodToKnow: 'Bom saber',
  factShared: 'A chamada tem um modo só para todos: se outra pessoa ligar ou desligar a criptografia, a sua chamada acompanha.',
  factOutsider: 'Se entrar alguém sem o Meet Enhancer, a criptografia desliga para todos, para essa pessoa conseguir ouvir e ver vocês.',
  factCaptions: 'Enquanto ela está ligada, as legendas, a transcrição e a gravação do Google não recebem nada. As legendas e a transcrição do Meet Enhancer continuam funcionando.',
  factCode: 'Ferramentas da reunião → Criptografia mostra um código de segurança. Se todos veem o mesmo código, ninguém trocou as chaves.',
  factCanvas: 'O Canvas, as enquetes e o Perg e Resp são sempre criptografados, seja qual for a escolha aqui.',
  followTitle: 'Abrir o Canvas junto', followHelp: 'Quando alguém abre ou fecha, abre ou fecha para todos, na mesma página.',
  knockTitle: 'Pedir para entrar automaticamente', knockHelp: 'Quando a reunião já tem um Canvas compartilhado.',
  captionsWho: 'Quem escreve as suas legendas',
  captionsMeetHelp: 'As legendas do próprio Meet. Não funcionam com a chamada criptografada.',
  captionsEnhancerHelp: 'Da transcrição ao vivo neste computador, inclusive em chamadas criptografadas. Aparecem enquanto o Transcrever está ligado (Ferramentas da reunião); fora isso, aparecem as do Google Meet.',
  captionsHint: 'Ligue e desligue as legendas no Meet, como sempre (botão CC ou tecla C). Tamanho e cor seguem as configurações de legenda do Meet.',
  transcription: 'Transcrição', modelTitle: 'Modelo de fala',
  modelHint: 'Baixado uma vez, na primeira transcrição. Depois disso o áudio não sai deste computador.',
  languageTitle: 'Idioma falado na chamada',
  micTitle: 'Transcrever meu microfone', micHelp: 'A sua fala aparece como "Você".',
  editorLead: 'Desenhe, destaque e edite qualquer página da web. Abra pelo ícone da extensão ou com Alt+Shift+E.',
  editorMeetingTitle: 'Abrir em todas as páginas durante uma chamada',
  editorMeetingHelp: 'A barra aparece embaixo de cada página que você visita enquanto está numa chamada do Meet. O Chrome pede acesso a todos os sites.',
  editorPanelTitle: 'Controles no painel lateral ao apresentar',
  editorPanelHelp: 'Quando você apresenta uma aba no Meet, os controles do editor vão para o painel lateral do Chrome e não aparecem no vídeo.',
  versionLabel: 'Versão', serverLabel: 'Servidor de salas', testServer: 'Testar o servidor',
};
if (PT) {
  document.documentElement.lang = 'pt-BR';
  for (const node of document.querySelectorAll('[data-i18n]')) {
    const text = PORTUGUESE[node.dataset.i18n];
    if (text) node.textContent = text;
  }
  for (const node of document.querySelectorAll('[data-i18n-label]')) {
    const text = PORTUGUESE[node.dataset.i18nLabel];
    if (text) node.setAttribute('aria-label', text);
  }
}

// ---- Saved feedback ----
let toastTimer = 0;
function saved() {
  const toast = $('toast');
  toast.textContent = tr('Saved', 'Salvo');
  toast.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-shown'), 1600);
}
const save = (values) => store.set(values).then(saved);

// Keeps a control in step with storage, also when another page (the popup, a Meet tab) changes it.
const watchers = new Map();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const [key, change] of Object.entries(changes)) watchers.get(key)?.(change.newValue);
});
async function bind(key, show) {
  watchers.set(key, show);
  show((await store.get(key))[key]);
}

function switchFor(id, key, { fallback, toStored = (on) => on, fromStored = (v) => v ?? fallback } = {}) {
  const input = $(id);
  void bind(key, (value) => { input.checked = !!fromStored(value); });
  input.addEventListener('change', () => { void save({ [key]: toStored(input.checked) }); });
}
function radiosFor(name, key, { fallback, toStored = (v) => v, fromStored = (v) => v }) {
  const radios = [...document.querySelectorAll(`input[name="${name}"]`)];
  const show = (value) => { const v = fromStored(value) ?? fallback; for (const r of radios) r.checked = r.value === v; };
  void bind(key, show);
  for (const r of radios) r.addEventListener('change', () => { if (r.checked) void save({ [key]: toStored(r.value) }); });
}

// ---- General ----
// Off is the start mode 'off'; on is Automatic ('full' and 'strict' from older builds count as on).
switchFor('enabled', 'meetMode', { fromStored: (v) => v !== 'off', toStored: (on) => (on ? 'auto' : 'off') });
switchFor('light-theme', 'meetLightTheme', { fromStored: (v) => v === true });

// ---- When a meeting starts ----
switchFor('auto-record', 'meetAutoRecord', { fromStored: (v) => v === true });
radiosFor('auto-record-kind', 'meetAutoRecordKind', { fallback: 'audio', fromStored: (v) => (v === 'video' ? 'video' : 'audio') });
async function showRecordingAvailable() {
  const { meetMode, meetAutoRecord } = await store.get(['meetMode', 'meetAutoRecord']);
  $('auto-record-off').hidden = meetMode !== 'off';
  $('auto-record').disabled = meetMode === 'off';
  $('auto-record-kind').disabled = meetMode === 'off' || meetAutoRecord !== true;
}
chrome.storage.onChanged.addListener((changes) => { if (changes.meetMode || changes.meetAutoRecord) void showRecordingAvailable(); });
void showRecordingAvailable();

// ---- Encryption ----
radiosFor('e2ee-start', 'meetE2eeStart', { fallback: 'auto', fromStored: (v) => (['auto', 'ask', 'manual'].includes(v) ? v : 'auto') });
const showEncryptionAvailable = (mode) => {
  const off = mode === 'off';
  $('encryption-off').hidden = !off;
  $('e2ee-start-group').disabled = off;
};
watchers.set('meetMode', ((previous) => (value) => { previous(value); showEncryptionAvailable(value); })(watchers.get('meetMode')));
void store.get('meetMode').then(({ meetMode }) => showEncryptionAvailable(meetMode));

// ---- Canvas ----
switchFor('follow', 'meetFollowCanvas', { fallback: true });
// Asking to join only exists without a group access key (room.js falls back to it).
void store.get('meetRoomKey').then(({ meetRoomKey }) => {
  if (String(meetRoomKey ?? defaults.key ?? '').trim()) return;
  $('auto-knock-row').hidden = false;
  switchFor('auto-knock', 'meetRoomAutoKnock', { fallback: defaults.autoKnock ?? true });
});

// ---- Captions ----
radiosFor('captions', 'meetCaptions', { fallback: 'meet', fromStored: (v) => (v?.provider === 'enhancer' ? 'enhancer' : 'meet'), toStored: (provider) => ({ provider }) });

// ---- Transcription: the same settings object the Transcribe window keeps ----
const TRANSCRIPTION = 'meetTranscription';
const whisper = PROVIDERS.find((p) => p.id === 'whisper-local');
const transcriptionDefaults = { provider: 'whisper-local', model: null, language: PT ? 'portuguese' : 'auto', mic: true };
let transcription = { ...transcriptionDefaults };
const loc = (text) => (typeof text === 'string' ? text : PT ? text.pt : text.en);
const LANGUAGE_NAMES = {
  auto: tr('Detect automatically', 'Detectar automaticamente'),
  portuguese: tr('Portuguese', 'Português'), english: tr('English', 'Inglês'), spanish: tr('Spanish', 'Espanhol'),
};
const MODEL_HELP = {
  turbo: tr('Best quality. Needs a recent graphics card.', 'Melhor qualidade. Precisa de uma placa de vídeo recente.'),
  small: tr('Good quality on most computers.', 'Boa qualidade na maioria dos computadores.'),
  base: tr('For simpler computers. Makes more mistakes.', 'Para computadores mais simples. Erra mais.'),
};
for (const model of whisper.models) {
  const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'model', value: model.id });
  const title = document.createElement('span');
  const size = Object.assign(document.createElement('span'), { className: 'size', textContent: ` · ${Math.round(model.size / 1e6)} MB` });
  title.append(loc(model.name), size);
  if (model.id === whisper.defaultModel) title.append(' ', Object.assign(document.createElement('span'), { className: 'badge', textContent: tr('Recommended', 'Recomendado') }));
  const help = Object.assign(document.createElement('small'), { textContent: MODEL_HELP[model.id] || model.detail });
  const text = Object.assign(document.createElement('span'), { className: 'row__text' });
  text.append(title, help);
  const label = Object.assign(document.createElement('label'), { className: 'choice' });
  label.append(input, text);
  $('models').append(label);
  input.addEventListener('change', () => { if (input.checked) saveTranscription({ provider: whisper.id, model: model.id }); });
}
for (const language of LANGUAGES) $('language').append(new Option(LANGUAGE_NAMES[language] || language, language));
$('language').addEventListener('change', () => saveTranscription({ language: $('language').value }));
$('mic').addEventListener('change', () => saveTranscription({ mic: $('mic').checked }));
function showTranscription(value) {
  transcription = { ...transcriptionDefaults, ...(value && typeof value === 'object' ? value : {}) };
  const model = whisper.models.some((m) => m.id === transcription.model) ? transcription.model : whisper.defaultModel;
  for (const r of document.querySelectorAll('input[name="model"]')) r.checked = r.value === model;
  $('language').value = LANGUAGES.includes(transcription.language) ? transcription.language : transcriptionDefaults.language;
  $('mic').checked = !!transcription.mic;
}
function saveTranscription(change) {
  transcription = { ...transcription, ...change };
  void save({ [TRANSCRIPTION]: transcription });
}
void bind(TRANSCRIPTION, showTranscription);

// ---- Page editor ----
// During calls on every page: needs access to all sites, asked here (a click on an extension page).
const ALL_SITES = ['https://*/*', 'http://*/*'];
void (async () => {
  const input = $('editor-meeting');
  const show = async (value) => { input.checked = (value ?? true) && await chrome.permissions.contains({ origins: ALL_SITES }); };
  void bind('peAutoMeeting', (value) => { void show(value); });
  input.addEventListener('change', async () => {
    if (input.checked) {
      const granted = await chrome.permissions.request({ origins: ALL_SITES }).catch(() => false);
      if (!granted) { input.checked = false; return; }
      void save({ peAutoMeeting: true });
    } else void save({ peAutoMeeting: false });
  });
})();
switchFor('editor-share-panel', 'peShareControls', { fromStored: (v) => v === 'panel', toStored: (on) => (on ? 'panel' : 'page') });

// ---- About ----
const version = chrome.runtime.getManifest().version;
$('version').textContent = version;
$('about-version').textContent = version;
async function serverAddress() {
  const { meetRoomServer } = await store.get('meetRoomServer');
  const server = String(meetRoomServer ?? defaults.server ?? '').trim().replace(/\/+$/, '');
  try { const u = new URL(server); if (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) return server; } catch {}
  return '';
}
void serverAddress().then((server) => {
  $('about-server').textContent = server ? new URL(server).host : tr('None (shared Canvas off in this version)', 'Nenhum (Canvas compartilhado desligado nesta versão)');
  $('test').disabled = !server;
});
// The server only serves Meet's origin, so the answer is opaque (no-cors): it proves the server is up.
$('test').addEventListener('click', async () => {
  const server = await serverAddress();
  if (!server) return;
  $('test').disabled = true;
  $('test-result').textContent = tr('Testing…', 'Testando…');
  const started = performance.now();
  try {
    await fetch(`${server}/health`, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
    $('test-result').textContent = tr(`The server is up (${Math.round(performance.now() - started)} ms).`, `O servidor está no ar (${Math.round(performance.now() - started)} ms).`);
  } catch (error) {
    $('test-result').textContent = error?.name === 'TimeoutError'
      ? tr('The server took too long to answer. Try again in a moment.', 'O servidor demorou demais para responder. Tente de novo daqui a pouco.')
      : tr('Can’t reach the server. Check your internet connection.', 'Não foi possível falar com o servidor. Confira a sua internet.');
  } finally { $('test').disabled = false; }
});

// ---- Section list: highlights the section on screen ----
const links = [...document.querySelectorAll('.nav__item')];
const sections = links.map((a) => document.querySelector(a.getAttribute('href')));
function markCurrent() {
  const top = 120;
  let current = sections[0];
  for (const s of sections) if (s.getBoundingClientRect().top <= top) current = s;
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) current = sections.at(-1);
  for (const a of links) a.setAttribute('aria-current', String(a.getAttribute('href') === `#${current.id}`));
}
addEventListener('scroll', markCurrent, { passive: true });
addEventListener('resize', markCurrent);
markCurrent();
