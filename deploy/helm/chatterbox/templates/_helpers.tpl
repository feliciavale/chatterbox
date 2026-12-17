{{- define "chatterbox.name" -}}
{{- .Release.Name -}}
{{- end -}}

{{- define "chatterbox.labels" -}}
app.kubernetes.io/part-of: chatterbox
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end -}}

{{/* Selector labels for one component: include with (dict "ctx" . "component" "api") */}}
{{- define "chatterbox.selector" -}}
app.kubernetes.io/name: {{ .component }}
app.kubernetes.io/instance: {{ .ctx.Release.Name }}
{{- end -}}

{{- define "chatterbox.postgresHost" -}}
{{- if .Values.postgresql.enabled -}}
{{ include "chatterbox.name" . }}-postgres
{{- else -}}
{{ required "postgresql.external.host is required when postgresql.enabled is false" .Values.postgresql.external.host }}
{{- end -}}
{{- end -}}

{{- define "chatterbox.postgresPort" -}}
{{- if .Values.postgresql.enabled -}}5432{{- else -}}{{ .Values.postgresql.external.port }}{{- end -}}
{{- end -}}

{{- define "chatterbox.redisUrl" -}}
{{- if .Values.redis.enabled -}}
redis://{{ include "chatterbox.name" . }}-redis:6379
{{- else -}}
{{ required "redis.external.url is required when redis.enabled is false" .Values.redis.external.url }}
{{- end -}}
{{- end -}}

{{/* Security settings shared by every container: no root, no privilege changes, read-only files */}}
{{- define "chatterbox.containerSecurity" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: ["ALL"]
{{- end -}}
