import { MigrationInterface, QueryRunner } from "typeorm";

export class AddPasswordHashToUsers1773228193097 implements MigrationInterface {
    name = 'AddPasswordHashToUsers1773228193097'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "users" ADD COLUMN "password_hash" character varying(255) NOT NULL DEFAULT ''`);
        await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "password_hash" DROP DEFAULT`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "password_hash"`);
    }

}
