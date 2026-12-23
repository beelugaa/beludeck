// Page de connexion, la même sur le PC, le téléphone et la tablette.
const ua = navigator.userAgent;
export const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || !!navigator.standalone;
const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const box = (store) => ({ get(k) { try { return store().getItem(k); } catch { return null; } }, set(k, v) { try { store().setItem(k, v); } catch { /* tant pis */ } } });
const kept = box(() => localStorage), here = box(() => sessionStorage);
const memory = { get() { try { return localStorage.getItem('pseudo') ?? ''; } catch { return ''; } }, set(v) { try { localStorage.setItem('pseudo', v); } catch { /* tant pis */ } } };

export const logout = () => fetch('/api/logout', { method: 'POST', body: '{}' }).catch(() => {});

// Sans « Rester connecté », rouvrir l'appli redemande le mot de passe
export async function forgetIfAsked() { if (kept.get('rester') === '0' && here.get('ici') !== '1') await logout(); }

export function askLogin({ account, local, forgot = false }, done) {
  const form = document.getElementById('login'), create = !account || forgot, back = (more) => askLogin({ account, local, ...more }, done);
  form.hidden = false;
  if (!account && !local) {
    form.innerHTML = '<h1>Presque prêt</h1><p>Crée ton compte sur le PC, dans la fenêtre qui s\'ouvre avec le deck. Reviens ensuite ici.</p><button>Réessayer</button>';
    form.onsubmit = (e) => { e.preventDefault(); location.reload(); };
    return;
  }
  form.innerHTML = `<h1>${forgot ? 'Choisis un nouveau mot de passe' : create ? 'Crée ton compte' : 'Connecte-toi'}</h1>
    <p>${forgot ? "Tes boutons et tes réglages ne changent pas. Ton téléphone ou ta tablette devra se reconnecter avec ce nouveau mot de passe." : create ? "Il reste sur ce PC. Tu l'utiliseras aussi sur ton téléphone et ta tablette. Choisis un mot de passe que tu n'utilises nulle part ailleurs." : 'Tes boutons sont gardés sur le PC, tu les retrouves en te connectant.'}</p>
    <label for="user">Pseudo</label><input id="user" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="40" required>
    <label for="pass">${forgot ? 'Nouveau mot de passe' : 'Mot de passe'}</label><input id="pass" name="password" type="password" autocomplete="${create ? 'new-password' : 'current-password'}" ${create ? 'minlength="8"' : ''} maxlength="200" required>
    ${create ? '<label for="pass2">Répète le mot de passe</label><input id="pass2" type="password" autocomplete="new-password" maxlength="200" required>' : ''}
    <label class="stay"><input id="stay" type="checkbox" ${kept.get('rester') === '0' ? '' : 'checked'}> Rester connecté</label>
    <p class="problem" role="alert"></p><button>${forgot ? 'Changer le mot de passe' : create ? 'Créer mon compte' : 'Se connecter'}</button>
    ${forgot ? '<button class="more" type="button">Retour</button>' : create ? '' : local ? '<button class="more" type="button">Mot de passe oublié ?</button>' : '<p class="tip">Mot de passe oublié ? Choisis-en un nouveau dans Belu\'Deck, sur le PC.</p>'}`;
  const more = form.querySelector('.more'); if (more) more.onclick = () => (forgot ? location.reload() : back({ forgot: true }));
  const user = form.querySelector('#user'), pass = form.querySelector('#pass'), problem = form.querySelector('.problem'), go = form.querySelector('button');
  user.value = memory.get(); (user.value ? pass : user).focus();
  form.onsubmit = async (e) => {
    e.preventDefault(); problem.textContent = '';
    if (create && pass.value !== form.querySelector('#pass2').value) { problem.textContent = 'Les deux mots de passe sont différents.'; return; }
    go.disabled = true;
    const device = (/iPhone/.test(ua) ? 'iPhone' : ios ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Téléphone Android' : 'Tablette Android') : local ? 'Ce PC' : 'Navigateur') + (standalone ? " (écran d'accueil)" : '');
    try {
      const r = await fetch(forgot ? '/api/forgot' : create ? '/api/signup' : '/api/login', { method: 'POST', body: JSON.stringify({ user: user.value, password: pass.value, device, stay: form.querySelector('#stay').checked }) });
      if (!r.ok) throw new Error((await r.json()).error);
      memory.set(user.value); kept.set('rester', form.querySelector('#stay').checked ? '1' : '0'); here.set('ici', '1'); form.replaceChildren(); form.hidden = true; done();
    } catch (err) { problem.textContent = err instanceof TypeError ? 'PC introuvable. Vérifie que le deck est lancé et que tu es sur le même Wi-Fi.' : err.message; go.disabled = false; pass.select(); }
  };
}
