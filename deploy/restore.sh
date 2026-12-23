#!/usr/bin/env bash
# Replaces the database with a backup. Stop the api and worker first (see docs/DEPLOY.md).
#   restore.sh <file name in deploy/backups>
set -euo pipefail

file="/backups/$(basename "${1:?Give the name of a file in deploy/backups}")"
[ -f "$file" ] || { echo "No such backup: $(basename "$file")" >&2; exit 1; }
gzip -t "$file" || { echo "This backup is damaged, nothing was changed" >&2; exit 1; }

# What is there now is saved first, so a wrong restore can be undone.
bash /scripts/backup.sh before-restore

mongosh --quiet mongodb://mongo:27017/course-service --eval 'db.dropDatabase()' > /dev/null
mongorestore --quiet --uri=mongodb://mongo:27017 --nsInclude='course-service.*' --archive="$file" --gzip
mongosh --quiet mongodb://mongo:27017/course-service --eval \
  'print(`Restored ${db.courses.countDocuments()} courses, ${db.lessons.countDocuments()} lessons, ${db.students.countDocuments()} students`)'
