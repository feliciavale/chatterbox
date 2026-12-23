locals {
  kubeconfig = pathexpand(var.kubeconfig)
}

provider "kubernetes" {
  config_path    = local.kubeconfig
  config_context = var.kube_context
}

provider "helm" {
  kubernetes = {
    config_path    = local.kubeconfig
    config_context = var.kube_context
  }
}
