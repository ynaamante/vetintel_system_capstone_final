import { apiFetch as fetch } from '../utils/apiFetch.js';
import { useState } from 'react';
import { Icons } from '../icons';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

export default function LoginPage({ onLogin }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [mustChange, setMustChange] = useState(false);
  const [pendingSession, setPendingSession] = useState(null);
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [failedAttempts, setFailedAttempts] = useState({});
  const [recoveryStep, setRecoveryStep] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [notice, setNotice] = useState('');
  const accountEmail = email.trim().toLowerCase();
  const showRecoveryHint = (failedAttempts[accountEmail] || 0) >= 3;

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setErr('');
    setNotice('');
    try {
      const response = await fetch(`${API_URL}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password: pw }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401) {
          setFailedAttempts(attempts => ({ ...attempts, [accountEmail]: (attempts[accountEmail] || 0) + 1 }));
        }
        setErr(data.error || 'Incorrect email or password.');
        return;
      }
      setFailedAttempts({});
      if (data.must_change_password) {
        setPendingSession(data);
        setMustChange(true);
      } else {
        onLogin(data, rememberMe);
      }
    } catch (error) {
      console.error('Login failed', error);
      setErr('Unable to connect to the server.');
    } finally {
      setLoading(false);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    if (newPw.length < 8 || newPw !== confirmPw) {
      setErr('Use at least 8 characters and make both passwords match.');
      return;
    }
    setLoading(true);
    setErr('');
    try {
      const response = await fetch(`${API_URL}/password/change`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${pendingSession.token}`,
        },
        body: JSON.stringify({ currentPassword: pw, newPassword: newPw }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to change password.');
      if (pendingSession.activation_pending) {
        setPendingSession(null);
        setMustChange(false);
        setPw('');
        setNewPw('');
        setConfirmPw('');
        setNotice('Password updated. Your clinic is awaiting subscription confirmation and activation.');
      } else {
        onLogin({ ...pendingSession, must_change_password: false }, rememberMe);
      }
    } catch (error) {
      setErr(error.message || 'Unable to change password.');
    } finally {
      setLoading(false);
    }
  }

  function showRecovery(step) {
    setRecoveryStep(step);
    setResetCode('');
    setNewPw('');
    setConfirmPw('');
    setErr('');
    setNotice('');
  }

  async function recoverPassword(event) {
    event.preventDefault();
    const sending = recoveryStep === 'email';
    if (!sending && newPw !== confirmPw) {
      setErr('Both passwords must match.');
      return;
    }
    setLoading(true);
    setErr('');
    setNotice('');
    try {
      const response = await fetch(`${API_URL}/password/clinic/${sending ? 'forgot' : 'reset'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sending
          ? { email: accountEmail }
          : { email: accountEmail, code: resetCode, password: newPw }),
      });
      const data = await response.json();
      if (!response.ok) {
        setErr(data.error || 'Unable to reset your password. Try again.');
        return;
      }
      if (sending) {
        setRecoveryStep('code');
      } else {
        showRecovery('');
        setPw('');
        setFailedAttempts(attempts => ({ ...attempts, [accountEmail]: 0 }));
        setNotice(data.message);
      }
    } catch {
      setErr('Unable to connect to the server.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-shell">
      <style>{`
        .login-shell {
          min-height: 100vh;
          display: grid;
          grid-template-columns: minmax(0, 60fr) minmax(0, 40fr);
          grid-template-rows: 1fr auto 1fr;
          grid-template-areas: "brand brand" "story form" ". .";
          position: relative;
          isolation: isolate;
          background: #edf9f7;
          color: #173239;
          font: 14px/1.5 Inter, system-ui, sans-serif;
          --story-padding: clamp(24px, 4.5vw, 76px);
        }
        .login-story-brand {
          grid-area: brand;
          align-self: start;
          display: block;
          width: clamp(160px, 16vw, 236px);
          height: auto;
          margin: clamp(10px, 1.6vw, 26px) 0 0 var(--story-padding);
        }
        .login-story {
          grid-area: story;
          min-width: 0;
          color: #143a3d;
        }
        .login-story-copy { padding-inline: var(--story-padding); }
        .login-story-heading {
          margin: 0 0 12px;
          font-size: clamp(24px, 2.55vw, 46px);
          font-weight: 800;
          line-height: 1.1;
          letter-spacing: -.035em;
        }
        .login-story-heading span { display: block; }
        .login-story-description { max-width: 43ch; margin: 0; font-size: clamp(13px, 1.25vw, 18px); }
        .login-story-features { display: grid; width: min(23vw, 355px); gap: clamp(10px, 1.25vw, 20px); margin: clamp(16px, 1.8vw, 28px) 0 0; padding: 0; list-style: none; }
        .login-story-feature { display: flex; align-items: flex-start; gap: clamp(8px, 1vw, 14px); }
        .login-story-icon {
          flex: none;
          width: clamp(34px, 3.6vw, 52px);
          aspect-ratio: 1;
          border-radius: 19%;
          background: url("${import.meta.env.BASE_URL}images/login-medical-icons.png") 50% var(--tile-position) / 215% 373% no-repeat;
        }
        .login-story-feature h2 { margin: 0 0 2px; font-size: clamp(12px, 1.2vw, 17px); line-height: 1.3; }
        .login-story-feature p { margin: 0; color: #31565a; font-size: clamp(11px, 1.04vw, 15px); line-height: 1.35; }
        .login-pets-banner {
          display: block;
          position: absolute;
          inset: 0;
          z-index: -1;
          width: 100%;
          height: 100%;
          object-fit: fill;
        }
        .login-panel{grid-area:form;display:grid;place-items:center;padding:clamp(24px,5vw,72px);background:#fff;position:relative}.login-form-wrap{width:min(100%,420px)}.login-form-wrap h2{margin:0;color:var(--ink);font-size:32px;line-height:1.15;letter-spacing:-.04em}.login-subtitle{margin:7px 0 26px;color:#61756c;font-size:14px}.login-field{display:grid;gap:7px;margin-bottom:17px}.login-field label{color:#263a32;font-size:12px;font-weight:650}.login-input-wrap{position:relative}.login-field-icon{position:absolute;top:50%;left:13px;z-index:1;display:grid;place-items:center;transform:translateY(-50%);color:#64796f;pointer-events:none}.login-field-icon svg{display:block;width:18px;height:18px}.login-input{width:100%;height:52px;padding:0 14px 0 43px;border:1px solid #d4e3d7;border-radius:9px;background:#fff;color:var(--ink);font:inherit;outline:none;transition:border .15s,box-shadow .15s}.login-input:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(8,107,80,.12)}.login-input.has-toggle{padding-right:44px}.login-eye{position:absolute;top:50%;right:12px;transform:translateY(-50%);display:grid;place-items:center;border:0;background:transparent;color:#61756c;cursor:pointer}.login-eye svg{display:block;width:19px;height:19px}
        .login-options{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 21px;font-size:12px}.login-remember{display:flex;align-items:center;gap:7px;color:#40564d}.login-remember input{width:15px;height:15px;margin:0;accent-color:var(--ink)}.login-forgot{padding:0;border:0;background:transparent;color:var(--ink);font:inherit;font-weight:650;cursor:pointer}.login-submit{width:100%;height:48px;border:0;border-radius:9px;background:var(--primary);color:#fff;font:inherit;font-weight:700;cursor:pointer;transition:background .15s}.login-submit:hover{background:#003526}.login-submit:disabled{opacity:.65;cursor:wait}.login-error{margin:12px 0 0;color:#b42318;font-size:12px}.login-footer{margin:22px 0 0;color:#718078;text-align:center;font-size:11px}
        /* Login form styling matched to the supplied reference. */
        .login-panel{align-self:start;background:transparent;padding:0 clamp(24px,3.6vw,60px)}
        .login-form-wrap{width:min(100%,448px)}
        .login-form-wrap h2{color:#143a3d;font-size:38px;font-weight:800;line-height:1.15;letter-spacing:-.035em}
        .login-subtitle{margin:6px 0 22px;color:#4b5563;font-size:15px;line-height:1.5}
        .login-field{gap:6px;margin-bottom:16px}
        .login-field label{color:#173239;font-size:13px;font-weight:750}
        .login-input{height:56px;border:1px solid #d6dedb;border-radius:12px;padding-left:47px;background:rgba(255,255,255,.9);color:#374151;font-size:15px;box-shadow:0 1px 2px rgba(1,56,38,.025)}
        .login-input::placeholder{color:#4b5563;opacity:1}
        .login-field-icon{left:16px;color:#0b777b}
        .login-field-icon svg{width:18px;height:18px;stroke-width:2.2}
        .login-eye{right:14px;color:#0b777b;padding:3px}
        .login-eye svg{width:21px;height:21px;stroke-width:2.2}
        .login-input:focus{border-color:#7fa699;box-shadow:0 0 0 2px rgba(8,107,80,.08)}
        .login-options{margin:18px 0 24px;font-size:13px}
        .login-remember{gap:9px;color:#374151}
        .login-remember input{appearance:none;width:17px;height:17px;border:1px solid #739c8c;border-radius:3px;background:#fff;display:grid;place-content:center;cursor:pointer}
        .login-remember input:checked{background:#0b777b;border-color:#0b777b}
        .login-remember input:checked::after{content:'';width:8px;height:4px;border-left:2px solid #fff;border-bottom:2px solid #fff;transform:translateY(-1px) rotate(-45deg)}
        .login-remember input:focus-visible{outline:2px solid #0a966b;outline-offset:3px}
        .login-forgot{color:#0b777b;font-size:13px;font-weight:750}
        .login-submit{height:54px;border:1px solid #0b777b;border-radius:11px;background:#0b777b;font-size:16px;font-weight:750;box-shadow:0 2px 5px rgba(20,58,61,.12)}
        .login-shell .login-submit[type="submit"]:hover:not(:disabled){background:#143a3d !important}
        .login-footer{margin-top:22px;color:#5b616b;font-size:12px}
        .login-field > .login-input{padding-left:14px}
        .login-recovery-actions{display:flex;flex-wrap:wrap;gap:12px 20px;margin-top:16px}
        .login-reset-hint{margin:12px 0 0;color:#31565a}
        @media(max-width:900px), (max-aspect-ratio: 5/4){
          .login-shell {
            grid-template-columns: minmax(0, 1fr);
            grid-template-rows: auto auto 1fr;
            grid-template-areas: "brand" "form" "story";
          }
          .login-story-brand { width: 186px; margin-block: 8px 12px; }
          .login-story-copy { padding-block: 30px 32px; }
          .login-story-features { width: min(100%, 355px); gap: 14px; }
          .login-story-feature h2 { font-size: 15px; }
          .login-story-feature p { font-size: 14px; }
          .login-panel { padding: 32px 24px 42px; }
          .login-pets-banner { position: static; z-index: auto; height: auto; }
        }
        @media(max-width:480px){.login-panel{padding:34px 22px 42px}.login-form-wrap h2{font-size:29px}}
      `}</style>
      <img
        className="login-story-brand"
        src={`${import.meta.env.BASE_URL}images/vetintel-sidebar-logo.png`}
        alt="VetIntel"
      />
      <section className="login-story" aria-label="About VetIntel">
        <div className="login-story-copy">
          <h1 className="login-story-heading">
            Smarter veterinary care.
            <span>Connected clinic records.</span>
          </h1>
          <p className="login-story-description">Better patient records. More informed decisions. Connected clinics.</p>
          <ul className="login-story-features">
            <li className="login-story-feature">
              <span className="login-story-icon" style={{ '--tile-position': '12%' }} aria-hidden="true" />
              <div>
                <h2>Multi-Clinic Network</h2>
                <p>Connect participating clinics through shared disease insights.</p>
              </div>
            </li>
            <li className="login-story-feature">
              <span className="login-story-icon" style={{ '--tile-position': '53.4%' }} aria-hidden="true" />
              <div>
                <h2>Privacy-First Architecture</h2>
                <p>Keep identifiable patient records within the clinic.</p>
              </div>
            </li>
            <li className="login-story-feature">
              <span className="login-story-icon" style={{ '--tile-position': '94.4%' }} aria-hidden="true" />
              <div>
                <h2>Disease Risk Monitoring</h2>
                <p>Monitor reported cases and identify potential disease trends.</p>
              </div>
            </li>
          </ul>
        </div>
        <img
          className="login-pets-banner"
          src={`${import.meta.env.BASE_URL}images/login-pets-banner.png`}
          alt=""
        />
      </section>
      <section className="login-panel"><div className="login-form-wrap">
        {recoveryStep ? <>
          <h2>Reset your password</h2>
          <p className="login-subtitle">{recoveryStep === 'email'
            ? 'Clinic owners can request a reset code using their registered email. Staff should contact their clinic owner to reset their password.'
            : `If ${accountEmail} belongs to a clinic owner, a six-digit code will arrive by email. The code expires after 10 minutes.`}</p>
          <form onSubmit={recoverPassword}>
            {recoveryStep === 'email' ? (
              <div className="login-field">
                <label htmlFor="reset-email">Email address</label>
                <input className="login-input" id="reset-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={loading} required />
              </div>
            ) : <>
              <div className="login-field">
                <label htmlFor="reset-code">Confirmation code</label>
                <input className="login-input" id="reset-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={resetCode} onChange={event => setResetCode(event.target.value.replace(/[^0-9]/g, ''))} required />
              </div>
              <div className="login-field">
                <label htmlFor="reset-password">New password</label>
                <input className="login-input" id="reset-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={newPw} onChange={event => setNewPw(event.target.value)} required />
              </div>
              <div className="login-field">
                <label htmlFor="reset-confirm-password">Confirm new password</label>
                <input className="login-input" id="reset-confirm-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={confirmPw} onChange={event => setConfirmPw(event.target.value)} required />
              </div>
            </>}
            <button className="login-submit" type="submit" disabled={loading}>
              {loading ? 'Please wait…' : recoveryStep === 'email' ? 'Send reset code' : 'Reset password'}
            </button>
            {err && <p className="login-error" role="alert">{err}</p>}
          </form>
          <div className="login-recovery-actions">
            <button className="login-forgot" type="button" disabled={loading} onClick={() => showRecovery('')}>Back to sign in</button>
            {recoveryStep === 'code' && <button className="login-forgot" type="button" disabled={loading} onClick={() => showRecovery('email')}>Request another code</button>}
          </div>
        </> : <>
        <h2>{mustChange ? 'Set a new password' : 'Welcome back'}</h2>
        <p className="login-subtitle">{mustChange ? 'Your temporary password must be changed before access.' : 'Sign in to your clinic node'}</p>
        <form onSubmit={mustChange ? changePassword : submit}>
          <div className="login-field"><label htmlFor="login-email">Email address</label><div className="login-input-wrap"><span className="login-field-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="m4.5 7 7.5 6 7.5-6" /></svg></span><input className="login-input" id="login-email" type="email" placeholder="you@clinic.com" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></div></div>
          <div className="login-field"><label htmlFor="login-password">Password</label><div className="login-input-wrap"><span className="login-field-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4.5" y="10" width="15" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /><circle cx="12" cy="15.5" r="1" /></svg></span><input className="login-input has-toggle" id="login-password" type={show ? 'text' : 'password'} placeholder="Enter your password" autoComplete="current-password" value={pw} onChange={(event) => setPw(event.target.value)} required /><button className="login-eye" type="button" onClick={() => setShow((value) => !value)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? Icons.eyeOff : Icons.eye}</button></div></div>
          {mustChange && <><div className="login-field"><label htmlFor="new-password">New password</label><input className="login-input" id="new-password" type="password" value={newPw} onChange={(event) => setNewPw(event.target.value)} minLength={8} required /></div><div className="login-field"><label htmlFor="confirm-password">Confirm new password</label><input className="login-input" id="confirm-password" type="password" value={confirmPw} onChange={(event) => setConfirmPw(event.target.value)} minLength={8} required /></div></>}
          {!mustChange && <div className="login-options"><label className="login-remember"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />Remember me</label><button className="login-forgot" type="button" disabled={loading} onClick={() => showRecovery('email')}>Forgot password?</button></div>}
          <button className="login-submit" type="submit" disabled={loading}>{loading ? 'Please wait…' : mustChange ? 'Change password and continue' : 'Sign in'}</button>
          {err && <p className="login-error" role="alert">{err}</p>}
        </form>
        {showRecoveryHint && !mustChange && (
          <p className="login-reset-hint" role="status">
            Staff, contact your clinic owner to reset your password. Clinic owners can{' '}
            <button className="login-forgot" type="button" disabled={loading} onClick={() => showRecovery('email')}>request a reset code</button>.
          </p>
        )}
        {notice && <p className="login-reset-hint" role="status">{notice}</p>}
        </>}
        <p className="login-footer">Restricted access · VetIntel v2.4.1</p>
      </div></section>
    </main>
  );
}
