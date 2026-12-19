/** Provisional presentation contracts. Copilot must confirm all shapes and operations. */
export interface AccountView { id: string; displayName?: string }
export interface CodeChallenge { reference: string; destinationLabel: string }
export interface ProfileView { id: string; displayName: string }
export interface ConversationView { id: string; title: string; preview?: string }
export interface MessageView { id: string; text: string; sentAt: string; isMine: boolean }
export interface Page<T> { items: T[]; nextCursor?: string }
export interface AuthPort {
  current(): Promise<AccountView | null>;
  signIn(input: { email: string }): Promise<CodeChallenge>;
  signUp(input: { email: string }): Promise<CodeChallenge>;
  signOut(): Promise<void>;
}
export interface OtpPort {
  verify(input: { reference: string; code: string }): Promise<AccountView>;
  resend(input: { reference: string }): Promise<CodeChallenge>;
}
export interface ProfilePort {
  get(): Promise<ProfileView>;
  update(input: { displayName: string }): Promise<ProfileView>;
}
export interface MessagingPort {
  conversations(cursor?: string): Promise<Page<ConversationView>>;
  start(input: { recipient: string }): Promise<ConversationView>;
  messages(conversationId: string, cursor?: string): Promise<Page<MessageView>>;
  send(input: { conversationId: string; text: string }): Promise<MessageView>;
}
export interface FrontendAdapters { auth?: AuthPort; otp?: OtpPort; profile?: ProfilePort; messaging?: MessagingPort }
export type PortResult<T> = { state: 'ok'; value: T } | { state: 'unavailable' | 'error' };
