# ---------- Argo CD and the Chatter Box app ----------

resource "helm_release" "argocd" {
  name             = "argocd"
  namespace        = "argocd"
  create_namespace = true
  repository       = "https://argoproj.github.io/argo-helm"
  chart            = "argo-cd"
  version          = "10.20.12"
  values           = [file("${path.module}/../../deploy/argocd/argocd-values.yaml")]
  wait             = var.wait_for_ready
}

# The app's namespace and Secret. Argo CD deploys the app into this namespace.
resource "kubernetes_namespace_v1" "chatterbox" {
  metadata {
    name = "chatterbox"
  }
}

# PostgreSQL keeps the password it was first set up with, so this Secret is only created when
# it is missing and never rewritten afterwards (ignore_changes). On a new cluster the password
# is random and the Google Client ID comes from .env (or the google_client_id variable).
resource "random_password" "postgres" {
  length  = 24
  special = false
}

locals {
  env_file         = "${path.module}/../../.env"
  env_client_id    = fileexists(local.env_file) ? try(regex("(?m)^GOOGLE_CLIENT_ID=(.*)$", file(local.env_file))[0], "") : ""
  google_client_id = trimspace(var.google_client_id != "" ? var.google_client_id : local.env_client_id)
}

resource "kubernetes_secret_v1" "chatterbox" {
  metadata {
    name      = "chatterbox-secrets"
    namespace = kubernetes_namespace_v1.chatterbox.metadata[0].name
  }

  data = {
    POSTGRES_PASSWORD = random_password.postgres.result
    GOOGLE_CLIENT_ID  = local.google_client_id
  }

  lifecycle {
    ignore_changes = [data]
    precondition {
      condition     = local.google_client_id != ""
      error_message = "No Google Client ID: set GOOGLE_CLIENT_ID in .env or the google_client_id variable."
    }
  }
}

# The Argo CD Application, through Argo's own argocd-apps chart. Its spec comes from
# deploy/argocd/chatterbox-app.yaml, so that file stays the one place to change it.
locals {
  chatterbox_app = yamldecode(file("${path.module}/../../deploy/argocd/chatterbox-app.yaml"))
}

resource "helm_release" "chatterbox_app" {
  name       = "argocd-apps"
  namespace  = "argocd"
  repository = "https://argoproj.github.io/argo-helm"
  chart      = "argocd-apps"
  version    = "2.0.10"
  values = [yamlencode({
    applications = {
      (local.chatterbox_app.metadata.name) = merge(
        { namespace = local.chatterbox_app.metadata.namespace },
        local.chatterbox_app.spec,
      )
    }
  })]
  # Adopt the Application that was created by hand before OpenTofu managed it
  take_ownership = true

  # The app needs its Secret, the Gateway class from Traefik, and the ServiceMonitor type from
  # the monitoring stack before Argo CD can sync it
  depends_on = [
    helm_release.argocd,
    helm_release.traefik,
    helm_release.kube_prometheus_stack,
    kubernetes_secret_v1.chatterbox,
  ]
}
