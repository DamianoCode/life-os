-- Role i uprawnienia lokalnej bazy. Zmieniaj razem ze skryptem ról w deploy/compose.yaml (configs: life-os-roles).
CREATE ROLE life_migration LOGIN PASSWORD 'local_migration';
CREATE ROLE life_auth LOGIN PASSWORD 'local_auth';
CREATE ROLE life_app LOGIN PASSWORD 'local_app';
ALTER DATABASE life_os OWNER TO life_migration;
REVOKE ALL ON DATABASE life_os FROM PUBLIC;
GRANT CONNECT ON DATABASE life_os TO life_auth, life_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO life_auth, life_app;
