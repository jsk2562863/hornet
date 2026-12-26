export type HostStatusState =
  | "starting"
  | "ready"
  | "failed"
  | "incompatible"
  | "stopped"
  | "external"

export type HostStatus = {
  state: HostStatusState
  message: string
  detail?: string
  hostVersion?: string
  apiVersion?: string
  capabilities?: string[]
}
