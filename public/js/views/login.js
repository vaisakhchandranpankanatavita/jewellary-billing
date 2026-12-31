// Sign-in and first-run setup. Pattern: Form (auth), one small form on a dark page, without the app sidebar.
import { el, api, values } from '../ui.js';
import { icon } from '../icons.js';
import { brilliant } from '../gem.js';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// A cut stone larger than the screen, with the form inside its table facet. It assembles facet by facet when the page
// opens, then turns very slowly while light moves over it. One facet glints with each key pressed.
function stone() {
  const lines = brilliant();
  [...lines.children].forEach((facet, i) => { facet.style.animationDelay = `${i * 20}ms`; });

  // Light moves over the stone as four sets of facets that brighten in turn. Each set is one picture that only
  // changes opacity, so the browser never has to redraw the stone.
  const sets = 4;
  const glows = Array.from({ length: sets }, (_, set) => {
    const glow = brilliant();
    glow.classList.add('gem-glow');
    glow.style.animationDelay = `0s, ${-set * 4}s`; // turning, then gleaming
    [...glow.children].forEach((facet, i, all) => { if (i % sets !== set || i === all.length - 1) facet.remove(); });
    return glow;
  });

  const light = brilliant();
  light.classList.add('gem-light');
  let next = 0;
  const flash = (facet) => {
    if (!still()) facet.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out' });
  };
  const glint = () => {
    next = (next + 7) % light.children.length; // a step of 7 jumps around the stone instead of circling it
    flash(light.children[next]);
  };
  // The facet under the pointer catches the light.
  light.addEventListener('pointerover', (event) => { if (event.target !== light) flash(event.target); });
  return { node: el('div', { className: 'stone', 'aria-hidden': 'true' }, lines, glows, light), glint };
}

// A labelled input that is checked when first left, and clears its error as soon as it is edited.
function entry({ id, label, check, ...props }) {
  const input = el('input', { id, name: id, required: true, 'aria-describedby': `${id}-error`, ...props });
  const error = el('p', { id: `${id}-error`, className: 'entry-error', role: 'alert' });
  const box = el('div', { className: 'entry-box' }, input);
  const top = el('div', { className: 'entry-top' }, el('label', { htmlFor: id }, label));
  const node = el('div', { className: 'entry' }, top, box, error);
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
  return { node, top, box, input, validate };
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
  const password = entry({ id: 'password', label: setup ? 'Password, 8 characters or more' : 'Password', type: 'password',
    autocomplete: setup ? 'new-password' : 'current-password',
    check: (value) => {
      if (setup) return value.length >= 8 ? '' : 'Use 8 characters or more.';
      return value ? '' : 'Enter your password.';
    } });
  const hide = revealPassword(password);

  const caps = el('p', { className: 'caps', role: 'status' });
  for (const type of ['keydown', 'keyup']) {
    password.input.addEventListener(type, (event) => {
      caps.textContent = event.getModifierState?.('CapsLock') ? 'Caps Lock is on' : '';
    });
  }
  password.input.addEventListener('blur', () => { caps.textContent = ''; });
  password.top.append(caps);

  const failure = el('p', { className: 'auth-failure', role: 'alert' });
  const label = el('span', {}, idle);
  const submit = el('button', { className: 'wide auth-submit' }, el('i', { 'aria-hidden': 'true' }), label);
  const form = el('form', { noValidate: true },
    el('h1', {}, setup ? 'Create the admin login' : 'Sign in'),
    el('p', { className: 'muted' }, setup ? 'This login manages stock, rates, accounts and other logins.'
      : 'Use your shop login to open bills, stock and metal rates.'),
    username.node, password.node, submit, failure);

  const brand = el('div', { className: 'brand' },
    el('img', { className: 'brand-mark', src: '/img/logo-mark.png', alt: '' }), el('span', {}, 'Jewellery Billing'));
  // Starts silent, because browsers only let a page start a video on its own without sound. The controls turn it on.
  const demo = el('video', { className: 'auth-demo', src: '/media/billing-demo.mp4', poster: '/media/billing-demo.jpg', muted: true, loop: true,
    playsInline: true, controls: true, preload: 'metadata', 'aria-label': 'Demo: a jewellery bill is made and sent to the customer’s phone' });
  const stage = el('div', { className: 'auth-stage' }, el('div', { className: 'auth-form' }, gem.node, form), demo);
  const foot = el('div', { className: 'auth-foot' });
  const status = el('p', { className: 'auth-status', role: 'status' });
  const page = el('div', { className: 'auth' }, brand, stage, foot, status);

  // Anything that keeps moving needs a way to stop it (WCAG 2.2.2). The choice is remembered on this computer.
  const pause = el('button', { type: 'button', className: 'auth-pause' });
  const setMoving = (moving) => {
    page.classList.toggle('is-paused', !moving);
    if (moving && !still()) demo.play().catch(() => {}); else demo.pause(); // a browser may refuse; the still picture and controls remain
    pause.title = moving ? 'Pause background' : 'Play background';
    pause.setAttribute('aria-label', pause.title);
    pause.replaceChildren(icon(moving ? 'pause' : 'play'));
  };
  setMoving(localStorage.getItem('signin-background') !== 'paused');
  pause.addEventListener('click', () => {
    const moving = page.classList.contains('is-paused');
    localStorage.setItem('signin-background', moving ? 'moving' : 'paused');
    setMoving(moving);
  });

  let busy = false;
  const setBusy = (on) => {
    busy = on;
    submit.setAttribute('aria-busy', String(on));
    label.textContent = on ? (setup ? 'Creating login' : 'Signing in') : idle;
  };

  // The form fades, the shop loads behind the page, then the page fades to reveal it. Nothing moves.
  async function enter() {
    const parts = [brand, form, demo, foot];
    page.style.top = `${-window.scrollY}px`;
    page.style.width = `${page.offsetWidth}px`; // a scrollbar appearing behind must not nudge the page
    page.classList.add('is-leaving');
    page.inert = true;
    const slow = setTimeout(() => { status.textContent = 'Loading your shop'; }, 600);
    try {
      const faded = still() ? [] : parts.map((part) => part.animate([{ opacity: 1 }, { opacity: 0 }],
        { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished);
      await Promise.all([onSignedIn(), ...faded]);
      clearTimeout(slow);
      if (!still()) await page.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' }).finished;
      page.remove();
    } catch (error) {
      // The login was right but the shop did not load, so bring the form back.
      clearTimeout(slow);
      status.textContent = '';
      parts.forEach((part) => part.getAnimations().forEach((animation) => animation.cancel()));
      page.inert = false;
      page.classList.remove('is-leaving');
      page.removeAttribute('style');
      document.getElementById('shell').hidden = true;
      throw error;
    }
  }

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
      await enter();
    } catch (error) {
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
    foot.append(el('div', { className: 'demo' },
      el('p', {}, 'This is a demo with sample data.'),
      demoLogins.map((login) => el('button', { type: 'button', className: 'ghost small', onclick: () => use(login) },
        `Sign in as ${login.label.toLowerCase()}`))));
  }

  foot.append(pause);
  document.getElementById('auth').replaceChildren(page);
  // Phones would open the keyboard over the page, so only focus for a mouse or trackpad.
  if (window.matchMedia('(pointer: fine)').matches) username.input.focus();
}
