using '../main.bicep'

param location = 'japaneast'
param environmentName = 'dev'
param namePrefix = 'alterock'
param accountBoundary = 'personal-free'
// Leave empty to auto-derive a short unique suffix from subscription + RG.
param uniqueSuffix = ''
param staticWebAppLocation = 'eastasia'
param functionAppsLocation = 'eastasia'
param includePostgres = false
