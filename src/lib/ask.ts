/** A yes-or-no question before something that can't be taken back. */
export interface Question {
  title: string;
  body?: string;
  /** What the confirming button says, e.g. "Delete". */
  yes: string;
  no?: string;
  danger?: boolean;
}
type Host = (question: Question) => Promise<boolean>;

let host: Host | undefined;

/** The app shows its own alert; the website keeps the browser's. */
export function setAskHost(next: Host | undefined): void {
  host = next;
}

export function ask(question: Question): Promise<boolean> {
  if (host) return host(question);
  return Promise.resolve(window.confirm(question.body ? question.title + "\n" + question.body : question.title));
}
