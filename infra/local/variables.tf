variable "kubeconfig" {
  description = "Path to the kubeconfig file."
  type        = string
  default     = "~/.kube/config"
}

variable "kube_context" {
  description = "kubeconfig context of the cluster to manage (Docker Desktop's built-in cluster)."
  type        = string
  default     = "docker-desktop"
}

variable "wait_for_ready" {
  description = "Wait for each Helm release to be ready before going on."
  type        = bool
  default     = true
}

variable "google_client_id" {
  description = "Google OAuth Client ID, only used when the Secret is first created. Empty: read GOOGLE_CLIENT_ID from the .env file in the repository root."
  type        = string
  default     = ""
}
