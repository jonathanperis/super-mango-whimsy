import { getAssetRoot } from '../core/assetBase';
import { bootBloodWeb } from './shell';

void bootBloodWeb({ startInStudio: false, basePath: getAssetRoot() });
