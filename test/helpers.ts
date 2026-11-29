// Outils des tests : un client dont les réponses HTTP sont simulées (aucun réseau).

import { OxiBounceClient } from "../src/index.ts";
import type { OxiBounceClientOptions } from "../src/index.ts";

/** Une requête reçue par le fetch simulé. */
export interface SentRequest {
  method: string;
  url: URL;
  headers: Headers;
  body: unknown;
}

/** Réponse simulée : une Response, une erreur à lever, ou une fonction qui en rend une. */
export type Answer = Response | Error | (() => Response | Promise<Response>);

export interface Harness {
  client: OxiBounceClient;
  requests: SentRequest[];
  sleeps: number[];
  /** Réponses pas encore consommées. */
  pending: Answer[];
}

export function harness(answers: Answer[], options: OxiBounceClientOptions = {}): Harness {
  const requests: SentRequest[] = [];
  const sleeps: number[] = [];
  const pending = [...answers];

  const fetch = async (input: string, init: RequestInit): Promise<Response> => {
    requests.push({
      method: init.method ?? "GET",
      url: new URL(input),
      headers: new Headers(init.headers),
      body: init.body,
    });
    const next = pending.shift();
    if (next === undefined) {
      throw new Error("No more simulated answers");
    }
    if (next instanceof Error) {
      throw next;
    }
    return typeof next === "function" ? next() : next;
  };

  const client = new OxiBounceClient("login", "password", {
    fetch,
    sleep: async (ms: number) => {
      sleeps.push(ms);
    },
    ...options,
  });

  return { client, requests, sleeps, pending };
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** Réponse d'erreur, comme l'API l'envoie : {"Code": ..., "Message": ...}. */
export function error(status: number, message: string): Response {
  return json({ Code: status, Message: message }, status);
}

export function empty(status = 204, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers });
}

/** Champs d'un corps application/x-www-form-urlencoded. */
export function form(request: SentRequest): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(String(request.body)));
}

/** Paramètres de l'URL. */
export function query(request: SentRequest): Record<string, string> {
  return Object.fromEntries(request.url.searchParams);
}

/** Une vérification terminée, comme GET /check la rend. */
export function doneCheck(id: number, email: string, result = "OK", details: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ID: id,
    Email: email,
    Status: "DONE",
    Result: result,
    ResultDetails: {
      Domain: "example.com",
      IsDisposable: false,
      IsFreemail: false,
      IsFormatValid: true,
      IsRisky: false,
      IsRobot: false,
      IsRole: false,
      Suggestion: "",
      Reason: "OK",
      MailSystem: "",
      ...details,
    },
  };
}

export function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
