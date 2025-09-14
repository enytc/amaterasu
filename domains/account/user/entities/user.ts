import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ database: 'defaultdb' })
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  firstName!: string;

  @Column()
  lastName!: string;
}
