# ---------- Gateway API and Traefik ----------
# Traefik chart 43.3.0 runs Traefik v3.8, which needs the Gateway API v1.7.0 definitions (CRDs),
# so the two versions change together.

locals {
  gateway_api_version = "v1.7.0"
}

# The Gateway API definitions come as one file of CRDs. kubectl's server-side apply installs or
# updates them, and running it again on an up-to-date cluster changes nothing. It runs again
# whenever the version above changes.
resource "terraform_data" "gateway_api_crds" {
  triggers_replace = [local.gateway_api_version, var.kube_context]

  provisioner "local-exec" {
    command = "kubectl --context ${var.kube_context} apply --server-side -f https://github.com/kubernetes-sigs/gateway-api/releases/download/${local.gateway_api_version}/standard-install.yaml"
    # The kubeconfig path goes in an environment variable, not the command line, so no quoting
    # is needed (Windows cmd and Linux shells quote differently)
    environment = {
      KUBECONFIG = local.kubeconfig
    }
  }
}

resource "helm_release" "traefik" {
  name             = "traefik"
  namespace        = "traefik"
  create_namespace = true
  repository       = "https://traefik.github.io/charts"
  chart            = "traefik"
  version          = "43.3.0"
  values           = [file("${path.module}/../../deploy/traefik-values.yaml")]
  wait             = var.wait_for_ready

  depends_on = [terraform_data.gateway_api_crds]
}

# ---------- metrics-server ----------
# Reports pod CPU and memory to the autoscaler (kubectl top, the HPA).
resource "helm_release" "metrics_server" {
  name       = "metrics-server"
  namespace  = "kube-system"
  repository = "https://kubernetes-sigs.github.io/metrics-server/"
  chart      = "metrics-server"
  version    = "3.14.0"
  # Docker Desktop's kubelet uses a self-signed certificate
  values = [yamlencode({ args = ["--kubelet-insecure-tls"] })]
  wait   = var.wait_for_ready
}
