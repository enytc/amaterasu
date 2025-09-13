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

interface IResolverParams<ParentType = any, ArgsType = any, ReturnType = any> {
  (parent: ParentType, args: ArgsType, contextValue: IResolverContext, info: GraphQLResolveInfo): ReturnType | Promise<ReturnType>;
}

export interface IResolver {
  readonly name: string;
  resolve(): Promise<void>;
}

export interface IQueryResolver {
  readonly name: string;
  resolve: IResolverParams<any, Record<string, any>, any>;
}

export interface IMutationResolver {
  readonly name: string;
  resolve: IResolverParams<any, Record<string, any>, any>;
}

export interface IFilter {
  iterator: IResolverParams<any, Record<string, any>, AsyncIterator<string>>;
  filter(payload: Record<string, any>, variables: Record<string, any>): boolean;
}

export interface ISubscriptionResolver {
  readonly name: string;
  useFilter(): IFilter;
}
