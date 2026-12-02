# What deploy/deploy.sh and deploy/setup.sh need to know about this project.
NAME=piano-estv
SITE_URL=https://piano.estv.fr
SERVICES=(backend frontend)
HEALTH_SERVICE=frontend
HEALTH_URL=http://127.0.0.1/health

# The database is saved and its update rehearsed on a copy by the app itself
# (backend/src/db/prepare.ts): its own restore.sh and DEPLOY.md go with that.
KEEP_FILES=(deploy/restore.sh docs/DEPLOY.md)

before_switch() {
  compose run --rm --no-deps -T backend node dist/scripts/prepare-db.js "$1"
}
