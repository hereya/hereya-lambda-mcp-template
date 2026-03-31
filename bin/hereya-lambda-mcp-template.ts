#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { HereyaLambdaMcpTemplateStack } from '../lib/hereya-lambda-mcp-template-stack';

const app = new cdk.App();
new HereyaLambdaMcpTemplateStack(app, process.env.STACK_NAME!, {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
