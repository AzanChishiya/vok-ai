"use client";

import { supabase } from "./supabase";
import type { Session } from "./types";
import { uid } from "./utils";

const SESSION_KEY = "vok:session";
const LOCAL_PREFIX = "vok:local:";
const SESSION_DAYS = 7;

type LocalUser = { id: string; username: string; salt: string; hash: string; createdAt: number };

function b64(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function derive(password: string, salt: Uint8Array): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as unknown as BufferSource, iterations: 210_000, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return b64(new Uint8Array(bits));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    if (!s?.id || !s?.username || s.expiresAt < Date.now()) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

export function setSession(s: Session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(s));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

export function isCloudAuth(): boolean {
  return Boolean(supabase);
}

export function validateUsername(raw: string): string | null {
  const u = raw.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,23}$/.test(u)) return "Use 3–24 characters: start with a letter, then letters, numbers or underscore.";
  return null;
}

export function validatePassword(p: string): string | null {
  if (p.length < 8) return "Use at least 8 characters.";
  if (p.length > 200) return "Password is too long.";
  return null;
}

function localUser(username: string): LocalUser | null {
  try {
    const raw = localStorage.getItem(LOCAL_PREFIX + username);
    return raw ? (JSON.parse(raw) as LocalUser) : null;
  } catch {
    return null;
  }
}

export async function signUp(usernameRaw: string, password: string): Promise<Session> {
  const username = usernameRaw.trim().toLowerCase();
  const uErr = validateUsername(username);
  if (uErr) throw new Error(uErr);
  const pErr = validatePassword(password);
  if (pErr) throw new Error(pErr);

  if (supabase) {
    const email = `${username}@vok.ai`;
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw new Error(error.message);
    if (!data.session) {
      throw new Error(
        "Account created, but Supabase requires email confirmation. Disable “Confirm email” in Supabase → Authentication → Providers → Email, then sign in.",
      );
    }
    const session: Session = { id: data.user?.id || username, username, mode: "supabase", expiresAt: Date.now() + SESSION_DAYS * 864e5 };
    setSession(session);
    await supabase.from("vok_profiles").upsert({ id: session.id, username }, { onConflict: "id" });
    return session;
  }

  if (localUser(username)) throw new Error("That username is taken on this device.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt);
  const user: LocalUser = { id: uid("local"), username, salt: b64(salt), hash, createdAt: Date.now() };
  localStorage.setItem(LOCAL_PREFIX + username, JSON.stringify(user));
  const session: Session = { id: user.id, username, mode: "local", expiresAt: Date.now() + SESSION_DAYS * 864e5 };
  setSession(session);
  return session;
}

export async function signIn(usernameRaw: string, password: string): Promise<Session> {
  const username = usernameRaw.trim().toLowerCase();
  if (!username || !password) throw new Error("Enter your username and password.");

  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({ email: `${username}@vok.ai`, password });
    if (error) throw new Error(error.message);
    if (!data.user) throw new Error("Sign in failed.");
    const session: Session = { id: data.user.id, username, mode: "supabase", expiresAt: Date.now() + SESSION_DAYS * 864e5 };
    setSession(session);
    return session;
  }

  const user = localUser(username);
  if (!user) throw new Error("No account with that username on this device.");
  const hash = await derive(password, fromB64(user.salt));
  if (!safeEqual(hash, user.hash)) throw new Error("Wrong password.");
  const session: Session = { id: user.id, username, mode: "local", expiresAt: Date.now() + SESSION_DAYS * 864e5 };
  setSession(session);
  return session;
}

export async function signOut() {
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch {
      // Local session is cleared even if the network call fails.
    }
  }
  clearSession();
}

export async function changePassword(username: string, current: string, next: string): Promise<void> {
  const pErr = validatePassword(next);
  if (pErr) throw new Error(pErr);
  if (supabase) {
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) throw new Error(error.message);
    return;
  }
  const user = localUser(username);
  if (!user) throw new Error("Local account not found.");
  const currentHash = await derive(current, fromB64(user.salt));
  if (!safeEqual(currentHash, user.hash)) throw new Error("Current password is wrong.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(next, salt);
  localStorage.setItem(LOCAL_PREFIX + username, JSON.stringify({ ...user, salt: b64(salt), hash }));
}

export function deleteLocalAccount(username: string) {
  localStorage.removeItem(LOCAL_PREFIX + username);
  localStorage.removeItem(SESSION_KEY);
}
