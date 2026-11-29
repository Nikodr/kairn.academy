// Pages parcours et légales : menu mobile, barre CTA mobile, demande de contact (envoi par assets/contact.js), choix du public.
(() => {
  // Menu mobile
  const btn = document.querySelector('.nav-toggle');
  const menu = document.getElementById('menu');
  if (btn && menu) {
    const set = open => { btn.setAttribute('aria-expanded', open); menu.classList.toggle('is-open', open); };
    btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.classList.contains('is-open')) { set(false); btn.focus(); } });
    document.addEventListener('click', e => { if (!e.target.closest('.top-nav')) set(false); });
  }

  // Sous-menu Parcours : clic, Échap et sortie du focus le referment
  document.querySelectorAll('.has-sub').forEach(item => {
    const toggle = item.querySelector('.sub-toggle');
    const setSub = open => { item.classList.toggle('is-open', open); toggle.setAttribute('aria-expanded', open); };
    toggle.addEventListener('click', () => setSub(!item.classList.contains('is-open')));
    item.addEventListener('keydown', e => { if (e.key === 'Escape' && item.classList.contains('is-open')) { e.stopPropagation(); setSub(false); toggle.focus(); } });
    item.addEventListener('focusout', e => { if (!item.contains(e.relatedTarget)) setSub(false); });
    document.addEventListener('click', e => { if (!item.contains(e.target)) setSub(false); });
  });

  // Barre CTA mobile : visible après le CTA du hero, masquée quand le bloc RDV est à l'écran
  const bar = document.querySelector('.sticky-cta');
  const heroCta = document.querySelector('.hero .cta');
  const rdv = document.getElementById('rdv');
  if (bar && heroCta && rdv && 'IntersectionObserver' in window) {
    let pastHero = false, onRdv = false;
    const update = () => {
      const on = pastHero && !onRdv;
      bar.classList.toggle('is-on', on);
      bar.setAttribute('aria-hidden', !on);
      bar.querySelector('a').tabIndex = on ? 0 : -1;
    };
    new IntersectionObserver(([e]) => { pastHero = !e.isIntersecting && e.boundingClientRect.top < 0; update(); }).observe(heroCta);
    new IntersectionObserver(([e]) => { onRdv = e.isIntersecting; update(); }, { rootMargin: '0px 0px -30% 0px' }).observe(rdv);
    update();
  }

  // Réservation : pré-remplissage, messages d'erreur rédigés, envoi vers Brevo
  const form = document.getElementById('booking');
  if (!form) return;
  // Pré-remplissage de l'équipe : ?equipe= dans l'URL, sinon la page métier
  const labels = { product: 'Produit', developpeurs: 'Dev', 'les-deux': 'Produit et Dev' };
  const param = new URLSearchParams(location.search).get('equipe');
  const team = labels[param] || labels[form.dataset.team];
  const teamField = form.querySelector('#equipe');
  if (team && teamField && !teamField.value) teamField.value = team;

  // Les liens [data-prefill] remplissent « Qu'est-ce qui vous amène ? », l'annoncent et amènent au premier champ à remplir
  const flag = form.querySelector('.booking-flag');
  document.querySelectorAll('[data-prefill]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    const area = form.querySelector('#contexte');
    if (area && !area.value.trim()) area.value = a.dataset.prefill;
    if (flag) { flag.hidden = false; flag.textContent = a.dataset.flag || 'Demande de mise en relation notée. Réservez votre créneau : nous organisons l\'échange avec une équipe formée.'; }
    form.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    const first = (a.dataset.focus && form.querySelector('#' + a.dataset.focus))
      || [...form.querySelectorAll('input[required]')].find(el => !el.value.trim()) || area;
    setTimeout(() => first.focus({ preventScroll: true }), 450);
  }));

  const messages = {
    nom: 'Indiquez votre prénom et votre nom.',
    email: 'Indiquez un email valide, par exemple prenom@entreprise.fr.',
  };
  const showError = (name, text) => {
    const box = form.querySelector(`#err-${name}`);
    if (box) box.textContent = text || '';
    form.querySelectorAll(`[name="${name}"]`).forEach(el => el.setAttribute('aria-invalid', text ? 'true' : 'false'));
  };
  const check = name => {
    const ok = form.elements[name].checkValidity();
    showError(name, ok ? '' : messages[name]);
    return ok;
  };
  Object.keys(messages).forEach(name => form.elements[name].addEventListener('blur', e => {
    if (e.target.getAttribute('aria-invalid') === 'true') check(name);
  }));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const note = form.querySelector('.booking-note');
    const invalid = Object.keys(messages).filter(name => !check(name));
    if (invalid.length) {
      note.textContent = '';
      form.querySelector(`[name="${invalid[0]}"]`).focus();
      return;
    }
    // Envoi vers Brevo (assets/contact.js)
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    note.textContent = 'Envoi en cours…';
    const result = await window.kairnContact.envoyer(form);
    button.disabled = false;
    if (result.ok) {
      form.reset();
      if (flag) flag.hidden = true;
      note.textContent = 'Merci, votre demande est bien envoyée. Nous vous proposons un créneau par email sous 24 h ouvrées.';
      return;
    }
    if (result.champ === 'email') {
      note.textContent = '';
      showError('email', messages.email);
      form.elements.email.focus();
      return;
    }
    note.textContent = "Votre demande n'a pas pu être envoyée. Réessayez dans un instant, ou écrivez-nous à nicolas@kairn.academy.";
  });
})();

// Choix du public (pages parcours). Sans JavaScript, les deux contenus restent affichés et les liens sont de simples ancres.
// Avec JavaScript, les liens deviennent des onglets ; #produit et #developpeurs ouvrent le bon contenu.
document.querySelectorAll('[data-publics]').forEach(root => {
  const nav = root.querySelector('.publics-nav');
  const tabs = [...nav.querySelectorAll('a')];
  const panels = tabs.map(tab => root.querySelector(tab.getAttribute('href')));
  const select = index => tabs.forEach((tab, i) => {
    tab.setAttribute('aria-selected', i === index);
    tab.tabIndex = i === index ? 0 : -1;
    panels[i].hidden = i !== index;
  });
  const indexOfHash = () => panels.findIndex(panel => '#' + panel.id === location.hash);

  const list = document.createElement('div');
  list.className = nav.className;
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-label', nav.getAttribute('aria-label'));
  tabs.forEach((tab, i) => {
    tab.id = `onglet-${panels[i].id}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panels[i].id);
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-labelledby', tab.id);
    list.append(tab);
  });
  nav.replaceWith(list);
  root.querySelector('.publics').classList.add('is-tabs');

  const activate = i => {
    select(i);
    history.replaceState(null, '', '#' + panels[i].id);
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', e => { e.preventDefault(); activate(i); });
    tab.addEventListener('keydown', e => {
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (e.key === ' ') { e.preventDefault(); activate(i); return; }
      if (next === undefined) return;
      e.preventDefault();
      const n = (next + tabs.length) % tabs.length;
      activate(n);
      tabs[n].focus();
    });
  });

  // Arrivée sur #produit ou #developpeurs : on ouvre le contenu et on montre le choix du public au-dessus.
  const fromHash = () => {
    const i = indexOfHash();
    if (i < 0) return;
    select(i);
    root.scrollIntoView({ block: 'start', behavior: 'auto' });
  };
  select(Math.max(0, indexOfHash()));
  addEventListener('hashchange', fromHash);
  if (indexOfHash() >= 0) {
    if (document.readyState === 'complete') requestAnimationFrame(fromHash);
    else addEventListener('load', () => requestAnimationFrame(fromHash), { once: true });
  }
});
