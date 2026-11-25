// The Agentes screen's rows (the phone's first slice of the desktop's Agentes): the team's agents, as the desktop lists them
// (not Zorel's own, not archived), in the order the server gives.
import { type Agent, isTeammate } from "@zorel/contracts"

export const teamAgents = (agents: ReadonlyArray<Agent>): ReadonlyArray<Agent> => agents.filter(isTeammate)
