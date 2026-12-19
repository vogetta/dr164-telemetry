'use strict';
// Cria ou atualiza o super-admin no banco.
// Uso: node create-admin.js <senha> [usuario]
// Exemplo: node create-admin.js minhaSenhaForte admin@minhaempresa.com.br
// O usuário também pode vir de ADMIN_USERNAME no .env (padrão: admin@example.com).

require('dotenv').config();
const { Pool } = require('pg');
const bcrypt   = require('bcryptjs');

const USERNAME = process.argv[3] || process.env.ADMIN_USERNAME || 'admin@example.com';
const NAME     = process.env.ADMIN_NAME    || 'Administrador';
const EMPRESA  = process.env.ADMIN_EMPRESA || 'Minha Empresa';
const ROLE     = 'admin';

async function main() {
    const senha = process.argv[2];
    if (!senha || senha.length < 8) {
        console.error('Uso: node create-admin.js <senha> [usuario]  (mínimo 8 caracteres)');
        process.exit(1);
    }

    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const hash = await bcrypt.hash(senha, 12);

    const existing = await pool.query('SELECT id FROM users WHERE username = $1', [USERNAME]);
    if (existing.rows.length > 0) {
        await pool.query(
            'UPDATE users SET name=$1, password=$2, role=$3, empresa=$4 WHERE username=$5',
            [NAME, hash, ROLE, EMPRESA, USERNAME]
        );
        console.log(`✓ Usuário '${USERNAME}' atualizado como admin.`);
    } else {
        await pool.query(
            'INSERT INTO users (name, username, password, role, empresa) VALUES ($1,$2,$3,$4,$5)',
            [NAME, USERNAME, hash, ROLE, EMPRESA]
        );
        console.log(`✓ Usuário '${USERNAME}' criado como admin.`);
    }

    await pool.end();
}

main().catch(e => { console.error(e.message); process.exit(1); });
