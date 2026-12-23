# ---------- Monitoring: Prometheus, Grafana, Loki, Alloy ----------
# Settings live in deploy/monitoring/, shared with the README's manual install steps.

resource "helm_release" "kube_prometheus_stack" {
  name             = "kps"
  namespace        = "monitoring"
  create_namespace = true
  repository       = "https://prometheus-community.github.io/helm-charts"
  chart            = "kube-prometheus-stack"
  version          = "96.9.3"
  values           = [file("${path.module}/../../deploy/monitoring/kube-prometheus-stack-values.yaml")]
  wait             = var.wait_for_ready
  # Grafana sets up its database on first start, which can take several minutes on a laptop
  timeout = 900
}

resource "helm_release" "loki" {
  name       = "loki"
  namespace  = "monitoring"
  repository = "https://grafana-community.github.io/helm-charts"
  chart      = "loki"
  version    = "22.6.0"
  values     = [file("${path.module}/../../deploy/monitoring/loki-values.yaml")]
  wait       = var.wait_for_ready
  timeout    = 600

  depends_on = [helm_release.kube_prometheus_stack]
}

resource "helm_release" "alloy" {
  name       = "alloy"
  namespace  = "monitoring"
  repository = "https://grafana.github.io/helm-charts"
  chart      = "alloy"
  version    = "1.17.0"
  values     = [file("${path.module}/../../deploy/monitoring/alloy-values.yaml")]
  wait       = var.wait_for_ready

  depends_on = [helm_release.loki]
}
