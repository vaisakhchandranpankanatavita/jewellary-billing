// Sign-in and first-run setup. Pattern: Form (auth), one centred card without the app sidebar.
import { el, api, values } from '../ui.js';
import { icon } from '../icons.js';
import { brilliant } from '../gem.js';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The stone assembles facet by facet when the page opens, and one facet glints as someone types.
function stone() {
  const lines = brilliant();
  const light = brilliant();
  light.classList.add('gem-light');
  [...lines.children].forEach((facet, i) => { facet.style.animationDelay = `${i * 20}ms`; });
  let next = 0;
  const flash = (facet) => {
    if (!still()) facet.animate([{ opacity: 0.7 }, { opacity: 0 }], { duration: 300, easing: 'ease-out' });
  };
  const glint = () => {
    next = (next + 7) % light.children.length; // a step of 7 jumps around the stone instead of circling it
    flash(light.children[next]);
  };
  // The facet under the pointer catches the light.
  light.addEventListener('pointerover', (event) => { if (event.target !== light) flash(event.target); });
  return { node: el('div', { className: 'stone' }, lines, light), glint };
}

// After sign-in everything else fades away and the stone moves to the middle while the shop loads.
async function whileLoading({ node, glint }, work) {
  const from = node.getBoundingClientRect();
  const screen = el('div', { className: 'auth-loading' });
  document.body.append(screen);
  screen.append(node, el('p', { role: 'status' }, 'Loading your shop'));
  const to = node.getBoundingClientRect();
  let sparkle;
  if (!still()) {
    screen.animate([{ backgroundColor: 'transparent' }, {}], { duration: 300, easing: 'ease-out' });
    const x = from.left + from.width / 2 - (to.left + to.width / 2);
    const y = from.top + from.height / 2 - (to.top + to.height / 2);
    node.animate([{ transform: `translate(${x}px, ${y}px) scale(${from.width / to.width})` }, { transform: 'none' }],
      { duration: 300, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    sparkle = setInterval(glint, 150);
  }
  try {
    // Long enough to read, even when the shop loads at once.
    await Promise.all([work(), new Promise((resolve) => setTimeout(resolve, 900))]);
    if (!still()) await screen.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished;
  } finally {
    clearInterval(sparkle);
    screen.remove();
  }
}

// A labelled input that is checked when first left, and clears its error as soon as it is edited.
function entry({ id, label, check, ...props }) {
  const input = el('input', { id, name: id, required: true, 'aria-describedby': `${id}-error`, ...props });
  const error = el('p', { id: `${id}-error`, className: 'entry-error', role: 'alert' });
  const box = el('div', { className: 'entry-box' }, input);
  const node = el('div', { className: 'entry' }, el('label', { htmlFor: id }, label), box, error);
  const clear = () => { input.removeAttribute('aria-invalid'); error.textContent = ''; };
  const validate = () => {
    const message = check(input.value);
    if (!message) { clear(); return true; }
    input.setAttribute('aria-invalid', 'true');
    error.textContent = message;
    return false;
  };
  input.addEventListener('input', clear);
  input.addEventListener('focus', clear);
  input.addEventListener('blur', (event) => { if (!box.contains(event.relatedTarget)) validate(); });
  return { node, box, input, validate };
}

function revealPassword({ box, input }) {
  const toggle = el('button', { type: 'button', className: 'reveal' });
  const paint = (shown) => {
    input.type = shown ? 'text' : 'password';
    toggle.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
    toggle.title = toggle.getAttribute('aria-label');
    toggle.replaceChildren(icon(shown ? 'eyeOff' : 'eye'));
  };
  toggle.addEventListener('click', () => paint(input.type === 'password'));
  paint(false);
  box.append(toggle);
  return () => paint(false);
}

export function authScreen({ setup, demoLogins = [], onSignedIn }) {
  const idle = setup ? 'Create login' : 'Sign in';
  const gem = stone();
  const username = entry({ id: 'username', label: 'Username', autocomplete: 'username', autocapitalize: 'none', spellcheck: false,
    maxLength: 40, check: (value) => (value.trim() ? '' : 'Enter your username.') });
  const password = entry({ id: 'password', label: 'Password', type: 'password',
    autocomplete: setup ? 'new-password' : 'current-password',
    check: (value) => {
      if (setup) return value.length >= 8 ? '' : 'Use 8 characters or more.';
      return value ? '' : 'Enter your password.';
    } });
  const hide = revealPassword(password);

  const caps = el('p', { className: 'caps', role: 'status' });
  for (const type of ['keydown', 'keyup']) {
    password.input.addEventListener(type, (event) => {
      caps.textContent = event.getModifierState?.('CapsLock') ? 'Caps Lock is on.' : '';
    });
  }
  password.input.addEventListener('blur', () => { caps.textContent = ''; });
  password.box.after(caps);

  const failure = el('p', { className: 'auth-failure', role: 'alert' });
  const label = el('span', {}, idle);
  const submit = el('button', { className: 'wide auth-submit' }, el('i', { 'aria-hidden': 'true' }), label);
  const form = el('form', { noValidate: true },
    el('img', { className: 'auth-mark', src: '/img/logo-mark.png', alt: '' }),
    el('h1', {}, setup ? 'Create the admin login' : 'Sign in'),
    el('p', { className: 'muted' }, setup ? 'This login manages stock, rates, accounts and other logins.'
      : 'Use your shop login to continue.'),
    username.node, password.node, failure, submit);
  const card = el('div', { className: 'auth-card' },
    el('div', { className: 'auth-side' }, gem.node,
      el('div', {}, el('p', { className: 'auth-name' }, 'Jewellery Billing'),
        el('p', {}, 'Bills, stock and metal rates for your shop counter.'))),
    form);

  let busy = false;
  const setBusy = (on) => {
    busy = on;
    submit.setAttribute('aria-busy', String(on));
    label.textContent = on ? (setup ? 'Creating login' : 'Signing in') : idle;
  };
  form.addEventListener('input', () => { failure.textContent = ''; gem.glint(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return; // the button stays clickable, so ignore a second press
    failure.textContent = '';
    const invalid = [username, password].filter((field) => !field.validate());
    if (invalid.length) {
      invalid[0].input.focus();
      invalid[0].validate(); // focusing clears the message, so show it again
      return;
    }
    setBusy(true);
    try {
      await api(setup ? '/api/setup' : '/api/login', values(form));
      hide();
      if (!still()) {
        // Every part of the card fades except the stone, which carries on into the loading screen.
        const others = [...form.children, gem.node.nextElementSibling];
        await Promise.all(others.map((part) => part.animate([{ opacity: 1 }, { opacity: 0 }],
          { duration: 150, easing: 'ease-in', fill: 'forwards' }).finished));
      }
      await whileLoading(gem, onSignedIn);
    } catch (error) {
      card.getAnimations({ subtree: true }).forEach((animation) => { if (animation.effect.getTiming().fill === 'forwards') animation.cancel(); });
      card.querySelector('.auth-side').prepend(gem.node);
      setBusy(false);
      // fetch throws a TypeError when the server cannot be reached.
      failure.textContent = error instanceof TypeError
        ? 'The server could not be reached. Check the connection and try again.' : `${error.message}.`.replace(/\.\.$/, '.');
      if (!still()) {
        form.animate([0, -6, 6, -3, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 300 });
      }
      password.input.focus();
      password.input.select();
    }
  });

  if (demoLogins.length) {
    const use = (login) => {
      username.input.value = login.username;
      password.input.value = login.password;
      form.requestSubmit();
    };
    form.append(el('div', { className: 'demo' },
      el('h2', {}, 'Demo logins'),
      el('p', { className: 'muted' }, 'Sample data only. Choose one to sign in.'),
      demoLogins.map((login) => el('div', { className: 'demo-login' },
        el('div', {}, el('b', {}, login.label), el('p', { className: 'figure' }, `${login.username} / ${login.password}`)),
        el('button', { type: 'button', className: 'ghost small', onclick: () => use(login) }, 'Sign in')))));
  }

  document.getElementById('auth').replaceChildren(el('div', { className: 'auth' }, card));
  // Phones would open the keyboard over the page, so only focus for a mouse or trackpad.
  if (window.matchMedia('(pointer: fine)').matches) username.input.focus();
}
