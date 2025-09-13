// Application imports
import { Context } from '@framework/interfaces/context';

// Module imports
import { GraphQLResolveInfo as ResolveInfo } from 'graphql';

export type GraphQLResolveInfo = ResolveInfo;

export interface IResolverContext {
  readonly context: Context;
  readonly token?: string;
  readonly user?: Record<string, any> | null;
}

export type IResolverParams = (parent: any, args: any, contextValue: IResolverContext | undefined, info: any) => any | Promise<any>;

type Params = Parameters<IResolverParams>;

export type IResolverSubscriptionParams = (...args: Params) => AsyncIterator<any> | Promise<AsyncIterator<any>>;

export interface IResolver {
  readonly name: string;
  resolve(): Promise<any>;
}

export interface IQueryResolver {
  readonly name: string;
  readonly useSchemas: Array<string>;
  resolve: IResolverParams;
}

export interface IMutationResolver {
  readonly name: string;
  readonly useSchemas: Array<string>;
  resolve: IResolverParams;
}

export interface IFilter {
  iterator: IResolverSubscriptionParams;
  filter(payload: Record<string, any> | undefined, variables: Record<string, any> | undefined): boolean;
}

export interface ISubscriptionResolver {
  readonly name: string;
  useFilter(): IFilter;
}
