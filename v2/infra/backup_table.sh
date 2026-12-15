#!/usr/bin/env bash
# On-demand DynamoDB backup of the environment's table, taken by `make infra-deploy` before CDK deploys.
# Point-in-time recovery (35 days) is on as well; this one is named after the deploy and kept until pruned.
# Usage: backup_table.sh <env> [keep]   (keeps the newest <keep> pre-deploy backups, default 10)
set -euo pipefail
ENV_NAME="${1:?env}"
KEEP="${2:-10}"
TABLE="dolphin-tracker-${ENV_NAME}"
PREFIX="predeploy-"

if ! aws dynamodb describe-table --table-name "$TABLE" >/dev/null 2>&1; then
  echo "No table $TABLE yet: nothing to back up"
  exit 0
fi
NAME="${PREFIX}$(date -u +%Y%m%dT%H%M%SZ)"
ARN=$(aws dynamodb create-backup --table-name "$TABLE" --backup-name "$NAME" \
  --query BackupDetails.BackupArn --output text)
echo "Backed up $TABLE as $NAME ($ARN)"

# Prune: the oldest pre-deploy backups beyond KEEP (other backups are left alone).
OLD=$(aws dynamodb list-backups --table-name "$TABLE" --backup-type USER \
  --query "sort_by(BackupSummaries[?starts_with(BackupName, '${PREFIX}')], &BackupCreationDateTime)[].BackupArn" \
  --output text | tr '\t' '\n' | sed '/^$/d')
COUNT=$(printf '%s\n' "$OLD" | sed '/^$/d' | wc -l | tr -d ' ')
if [ "$COUNT" -gt "$KEEP" ]; then
  printf '%s\n' "$OLD" | head -n $((COUNT - KEEP)) | while read -r arn; do
    aws dynamodb delete-backup --backup-arn "$arn" >/dev/null && echo "Removed old backup $arn"
  done
fi
