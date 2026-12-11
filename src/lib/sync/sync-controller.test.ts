import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSyncController } from "./sync-controller";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const flush = () => vi.advanceTimersByTimeAsync(0);
const NOW = new Date("2026-12-11T12:00:00.000Z");

function setup(options: { online?: boolean; run?: () => Promise<unknown> } = {}) {
  const run = vi.fn(options.run ?? (() => Promise.resolve("ok")));
  const controller = createSyncController({
    run,
    online: options.online ?? true,
    debounceMs: 1_000,
    retryBaseMs: 2_000,
    retryMaxMs: 10_000,
    now: () => NOW,
  });
  return { run, controller };
}

describe("démarrage et état", () => {
  it("n'a rien fait au départ, et dit s'il est hors ligne", () => {
    expect(setup().controller.getState()).toEqual({
      status: "idle",
      lastSyncedAt: null,
      lastResult: null,
      error: null,
    });
    expect(setup({ online: false }).controller.getState().status).toBe("offline");
  });

  it("prévient ses abonnés à chaque changement d'état", async () => {
    const { controller } = setup();
    const seen: string[] = [];
    controller.subscribe(() => seen.push(controller.getState().status));
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(seen).toEqual(["syncing", "idle"]);
  });

  it("garde l'heure et le résultat de la dernière passe réussie", async () => {
    const { controller } = setup({ run: () => Promise.resolve({ invalid: 2 }) });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(controller.getState()).toMatchObject({
      status: "idle",
      lastSyncedAt: NOW,
      lastResult: { invalid: 2 },
    });
  });
});

describe("déclenchement", () => {
  it("regroupe plusieurs demandes rapprochées en une seule passe", async () => {
    const { controller, run } = setup();
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(400);
    controller.requestSync();
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("ne lance jamais deux passes en même temps, et en refait une pour la demande reçue entre-temps", async () => {
    let release: () => void = () => undefined;
    const { controller, run } = setup({
      run: () => new Promise<void>((resolve) => (release = resolve)),
    });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(1);

    controller.requestSync(); // pendant la passe
    await vi.advanceTimersByTimeAsync(5_000);
    expect(run).toHaveBeenCalledTimes(1);

    release();
    await flush();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("échec et reprise", () => {
  it("passe en erreur puis réessaie avec un délai croissant, plafonné", async () => {
    const { controller, run } = setup({ run: () => Promise.reject(new Error("réseau")) });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(controller.getState().status).toBe("error");
    expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_000); // 1er délai : 2 s
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4_000); // 2e : 4 s
    expect(run).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(8_000); // 3e : 8 s
    expect(run).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(10_000); // 4e : plafonné à 10 s, et non 16
    expect(run).toHaveBeenCalledTimes(5);
  });

  it("revient à « à jour » dès qu'une passe réussit, et garde l'erreur en attendant", async () => {
    let fail = true;
    const { controller } = setup({
      run: () => (fail ? Promise.reject(new Error("réseau")) : Promise.resolve()),
    });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(controller.getState()).toMatchObject({ status: "error", error: expect.any(Error) });

    fail = false;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(controller.getState()).toMatchObject({ status: "idle", error: null });
  });
});

describe("synchronisation immédiate", () => {
  it("lance une passe tout de suite, sans attendre le regroupement", async () => {
    const { controller, run } = setup();
    controller.syncNow();
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("ne tente rien hors ligne et ne double pas une passe en cours", async () => {
    const offline = setup({ online: false });
    offline.controller.syncNow();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(offline.run).not.toHaveBeenCalled();

    let release: () => void = () => undefined;
    const { controller, run } = setup({
      run: () => new Promise<void>((resolve) => (release = resolve)),
    });
    controller.syncNow();
    await flush();
    controller.syncNow();
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    release();
  });
});

describe("réseau", () => {
  it("ne tente rien hors ligne", async () => {
    const { controller, run } = setup({ online: false });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).not.toHaveBeenCalled();
    expect(controller.getState().status).toBe("offline");
  });

  it("repart tout de suite au retour du réseau", async () => {
    const { controller, run } = setup({ online: false });
    controller.setOnline(true);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("annule la reprise prévue quand le réseau tombe, puis repart à son retour", async () => {
    const { controller, run } = setup({ run: () => Promise.reject(new Error("réseau")) });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    controller.setOnline(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(controller.getState().status).toBe("offline");

    controller.setOnline(true);
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("au retour du réseau, se dit en cours avant même que la passe parte", async () => {
    const { controller } = setup({ run: () => new Promise(() => {}), online: false });
    controller.setOnline(true);
    // Pas « idle » : avec la date d'une passe ancienne, l'interface le prendrait pour « à jour ».
    expect(controller.getState().status).toBe("syncing");
  });

  it("oublie l'erreur au retour du réseau : la passe qui repart n'en garde pas", async () => {
    let attempt = 0;
    const { controller } = setup({
      run: () => (++attempt === 1 ? Promise.reject(new Error("réseau")) : new Promise(() => {})),
    });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(controller.getState()).toMatchObject({ status: "error", error: expect.any(Error) });

    controller.setOnline(false);
    controller.setOnline(true);
    await flush();
    expect(controller.getState()).toMatchObject({ status: "syncing", error: null });
  });

  it("une panne survenue hors ligne s'affiche « hors ligne », pas « erreur »", async () => {
    let fail: (reason: Error) => void = () => undefined;
    const { controller } = setup({
      run: () => new Promise<void>((_, reject) => (fail = reject)),
    });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    controller.setOnline(false);
    fail(new Error("réseau coupé"));
    await flush();
    expect(controller.getState().status).toBe("offline");
  });
});

describe("arrêt", () => {
  it("ne fait plus rien après stop, même avec une reprise en attente", async () => {
    const { controller, run } = setup({ run: () => Promise.reject(new Error("réseau")) });
    controller.requestSync();
    await vi.advanceTimersByTimeAsync(1_000);
    controller.stop();
    controller.requestSync();
    controller.setOnline(false);
    controller.setOnline(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("une passe qui se termine après stop ne prévient plus personne", async () => {
    let release: () => void = () => undefined;
    const { controller } = setup({
      run: () => new Promise<void>((resolve) => (release = resolve)),
    });
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.syncNow();
    await flush();
    listener.mockClear();
    controller.stop();
    release();
    await flush();
    expect(listener).not.toHaveBeenCalled();
  });
});
