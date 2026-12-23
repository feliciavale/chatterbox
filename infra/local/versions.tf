# Infrastructure for the local Docker Desktop cluster, as code (OpenTofu).
# Everything around the app: Gateway API, Traefik, metrics-server, Argo CD, the monitoring
# stack, the chatterbox namespace and Secret, and the Argo CD Application that deploys the app.
# Argo CD then deploys Chatter Box itself from Git (see deploy/argocd/chatterbox-app.yaml).

terraform {
  required_version = ">= 1.13.0"

  required_providers {
    helm = {
      source  = "hashicorp/helm"
      version = "~> 3.3"
    }
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.6"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }
}
