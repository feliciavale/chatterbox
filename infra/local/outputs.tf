output "next_steps" {
  description = "Where things are."
  value       = <<-EOT
    App:       http://localhost
    Argo CD:   kubectl port-forward svc/argocd-server -n argocd 8081:80, then http://localhost:8081
    Grafana:   kubectl port-forward svc/kps-grafana -n monitoring 3000:80, then http://localhost:3000
  EOT
}
