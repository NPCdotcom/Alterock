targetScope = 'subscription'

@description('Azure region for all Phase 0 resources.')
param location string = 'japaneast'

@description('Environment slot. Phase 0 uses only dev.')
@allowed(['dev'])
param environmentName string = 'dev'

@description('Short product prefix for naming.')
param namePrefix string = 'alterock'

@description('Account boundary marker (personal-free | alterbooth).')
@allowed(['personal-free', 'alterbooth'])
param accountBoundary string = 'personal-free'

@description('Optional unique suffix for globally unique names (kv/storage).')
param uniqueSuffix string = ''

@description('Static Web Apps Free SKU region (often differs from Japan East).')
param staticWebAppLocation string = 'eastasia'

@description('Functions / App Service Plan region (free trial Y1 quota may be 0 in Japan East).')
param functionAppsLocation string = 'eastasia'

@description('Deploy PostgreSQL Flexible (B1ms). Default false to protect free credit.')
param includePostgres bool = false

var commonTags = {
  project: namePrefix
  env: environmentName
  boundary: accountBoundary
  phase: 'phase0'
  purpose: 'debug-deploy'
}

var resourceGroupName = 'rg-${namePrefix}-${environmentName}'
var suffix = empty(uniqueSuffix) ? take(uniqueString(subscription().subscriptionId, resourceGroupName), 6) : uniqueSuffix

// Globally unique-ish names (storage: 3–24 lowercase alphanumeric)
var storageAccountName = toLower(take('st${namePrefix}${environmentName}${suffix}', 24))
var keyVaultName = take('kv-${namePrefix}-${environmentName}-${suffix}', 24)
var functionApiName = 'func-${namePrefix}-api-${environmentName}'
var functionWorkerName = 'func-${namePrefix}-worker-${environmentName}'
var staticWebAppName = 'swa-${namePrefix}-web-${environmentName}'
var postgresName = 'psql-${namePrefix}-${environmentName}'

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: resourceGroupName
  location: location
  tags: commonTags
}

module platform 'modules/platform-dev.bicep' = {
  name: 'alterock-platform-${environmentName}'
  scope: rg
  params: {
    location: location
    staticWebAppLocation: staticWebAppLocation
    functionAppsLocation: functionAppsLocation
    tags: commonTags
    storageAccountName: storageAccountName
    keyVaultName: keyVaultName
    functionApiName: functionApiName
    functionWorkerName: functionWorkerName
    staticWebAppName: staticWebAppName
    postgresName: postgresName
    includePostgres: includePostgres
  }
}

output subscriptionId string = subscription().subscriptionId
output resourceGroupName string = rg.name
output location string = location
output accountBoundary string = accountBoundary
output storageAccountName string = platform.outputs.storageAccountName
output keyVaultName string = platform.outputs.keyVaultName
output functionApiName string = platform.outputs.functionApiName
output functionWorkerName string = platform.outputs.functionWorkerName
output staticWebAppName string = platform.outputs.staticWebAppName
output postgresName string = platform.outputs.postgresName
