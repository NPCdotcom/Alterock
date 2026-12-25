@description('Azure region for most resources.')
param location string

@description('Region for Static Web App (Free SKU availability).')
param staticWebAppLocation string = 'eastasia'

@description('Region for Function Apps / Consumption plan.')
param functionAppsLocation string = 'eastasia'

@description('Common tags applied to every resource.')
param tags object

@description('Storage account name (globally unique, lowercase).')
param storageAccountName string

@description('Key Vault name (globally unique).')
param keyVaultName string

@description('API Function App name.')
param functionApiName string

@description('Worker Function App name.')
param functionWorkerName string

@description('Static Web App name.')
param staticWebAppName string

@description('PostgreSQL Flexible Server name.')
param postgresName string

@description('When false, skip PostgreSQL (main cost). Enable after free-tier check.')
param includePostgres bool = false

@description('Administrator login for PostgreSQL when includePostgres=true.')
param postgresAdminLogin string = 'alterockadmin'

@secure()
@description('Administrator password for PostgreSQL when includePostgres=true.')
param postgresAdminPassword string = ''

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageAccountName
  location: location
  tags: tags
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  properties: {
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource queueService 'Microsoft.Storage/storageAccounts/queueServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

resource classifyQueue 'Microsoft.Storage/storageAccounts/queueServices/queues@2023-05-01' = {
  parent: queueService
  name: 'alterock-classify'
}

resource keyVault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: keyVaultName
  location: location
  tags: tags
  properties: {
    sku: {
      family: 'A'
      name: 'standard'
    }
    tenantId: subscription().tenantId
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
    publicNetworkAccess: 'Enabled'
  }
}

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: 'asp-${functionApiName}'
  location: functionAppsLocation
  tags: tags
  sku: {
    name: 'Y1'
    tier: 'Dynamic'
  }
  properties: {
    reserved: true
  }
}

resource functionApi 'Microsoft.Web/sites@2023-12-01' = {
  name: functionApiName
  location: functionAppsLocation
  tags: tags
  kind: 'functionapp,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'Node|24'
      ftpsState: 'Disabled'
      // Keeps API and worker together under the database connection limit.
      functionAppScaleLimit: 2
      appSettings: [
        {
          name: 'AzureWebJobsStorage'
          value: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};EndpointSuffix=${environment().suffixes.storage};AccountKey=${storage.listKeys().keys[0].value}'
        }
        {
          name: 'FUNCTIONS_EXTENSION_VERSION'
          value: '~4'
        }
        {
          name: 'FUNCTIONS_WORKER_RUNTIME'
          value: 'node'
        }
        {
          name: 'WEBSITE_NODE_DEFAULT_VERSION'
          value: '~24'
        }
      ]
    }
  }
}

resource functionWorker 'Microsoft.Web/sites@2023-12-01' = {
  name: functionWorkerName
  location: functionAppsLocation
  tags: tags
  kind: 'functionapp,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'Node|24'
      ftpsState: 'Disabled'
      functionAppScaleLimit: 2
      appSettings: [
        {
          name: 'AzureWebJobsStorage'
          value: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};EndpointSuffix=${environment().suffixes.storage};AccountKey=${storage.listKeys().keys[0].value}'
        }
        {
          name: 'FUNCTIONS_EXTENSION_VERSION'
          value: '~4'
        }
        {
          name: 'FUNCTIONS_WORKER_RUNTIME'
          value: 'node'
        }
        {
          name: 'WEBSITE_NODE_DEFAULT_VERSION'
          value: '~24'
        }
        {
          name: 'DATABASE_POOL_MAX'
          value: '4'
        }
      ]
    }
  }
}

resource staticWebApp 'Microsoft.Web/staticSites@2023-12-01' = {
  name: staticWebAppName
  location: staticWebAppLocation
  tags: tags
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {
    allowConfigFileUpdates: true
  }
}

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = if (includePostgres) {
  name: postgresName
  location: location
  tags: tags
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    version: '16'
    administratorLogin: postgresAdminLogin
    administratorLoginPassword: postgresAdminPassword
    storage: {
      storageSizeGB: 32
    }
    backup: {
      backupRetentionDays: 7
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
  }
}

// Allow Azure services (Functions) to reach Flexible Server over public access.
resource postgresFirewallAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = if (includePostgres) {
  parent: postgres
  name: 'AllowAzureServices'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

resource postgresDatabase 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = if (includePostgres) {
  parent: postgres
  name: 'alterock'
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

output storageAccountName string = storage.name
output storageAccountId string = storage.id
output keyVaultName string = keyVault.name
output keyVaultId string = keyVault.id
output functionApiName string = functionApi.name
output functionApiDefaultHostName string = functionApi.properties.defaultHostName
output functionWorkerName string = functionWorker.name
output staticWebAppName string = staticWebApp.name
output staticWebAppDefaultHostName string = staticWebApp.properties.defaultHostname
output postgresName string = includePostgres ? postgres!.name : ''
output classifyQueueName string = classifyQueue.name
