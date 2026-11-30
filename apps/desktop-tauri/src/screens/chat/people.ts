// People in a shared channel (spec 030; GPUI `history.rs` user_row and `zorel_model::people`): who wrote a message, and the
// round avatar a person gets (their initials, never an agent's face). Only a team server has people: on a local engine
// `me` is undefined, every channel is private and none of this shows.
import type { Chat, Message } from "./types"

export interface Person {
  id: string
  name: string
}

export { initials } from "./panels/context"

/** A person's name by id; an id the team list does not know reads as the id. */
export const personName = (people: ReadonlyArray<Person>, id: string): string => people.find((p) => p.id === id)?.name ?? id

/** Whether the chat is a shared channel (derived by the engine from its people). */
const isShared = (chat: Pick<Chat, "visibility"> | undefined): boolean => chat?.visibility === "shared"

/**
 * The name of someone else who wrote this message in a shared channel, or undefined when it is yours (or the chat is
 * private, or the message has no author): yours stay a bubble on the right, theirs get a byline on the left.
 */
export function foreignAuthor(message: Pick<Message, "authorPersonId">, chat: Pick<Chat, "visibility"> | undefined, me: string | undefined, people: ReadonlyArray<Person>): string | undefined {
  const author = message.authorPersonId
  if (!author || !isShared(chat) || author === me) return undefined
  return personName(people, author)
}
