import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAutoRelogin, isAutoReloginBlocked, recordAutoRelogin, RELOGIN_COOLDOWN_MS, RELOGIN_WINDOW_MS } from './relogin-guard';

// Garde contre les boucles de reconnexion automatique (incident du 24/11).
describe('garde de reconnexion automatique', () => {
  afterEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  const T0 = 1_800_000_000_000;

  it('aucune reconnexion récente : autorisée', () => {
    expect(isAutoReloginBlocked(T0)).toBe(false);
  });

  it('moins de 30 s après une reconnexion automatique : bloquée ; au-delà, autorisée', () => {
    recordAutoRelogin(T0);
    expect(isAutoReloginBlocked(T0 + 1_000)).toBe(true);
    expect(isAutoReloginBlocked(T0 + RELOGIN_COOLDOWN_MS - 1)).toBe(true);
    expect(isAutoReloginBlocked(T0 + RELOGIN_COOLDOWN_MS)).toBe(false);
  });

  it('deux reconnexions dans les 2 minutes : la troisième est bloquée ; hors fenêtre, elles ne comptent plus', () => {
    recordAutoRelogin(T0);
    recordAutoRelogin(T0 + 40_000);
    expect(isAutoReloginBlocked(T0 + 80_000)).toBe(true);
    expect(isAutoReloginBlocked(T0 + RELOGIN_WINDOW_MS + 1)).toBe(false);
  });

  it('effacement : la garde repart de zéro', () => {
    recordAutoRelogin(T0);
    clearAutoRelogin();
    expect(isAutoReloginBlocked(T0 + 1)).toBe(false);
  });

  it('contenu illisible ou stockage indisponible : jamais d’exception, jamais de blocage', () => {
    window.sessionStorage.setItem('ida.autoRelogin', '{pas du json');
    expect(isAutoReloginBlocked(T0)).toBe(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(() => recordAutoRelogin(T0)).not.toThrow();
    expect(isAutoReloginBlocked(T0 + 1)).toBe(false);
    expect(() => clearAutoRelogin()).not.toThrow();
  });
});
