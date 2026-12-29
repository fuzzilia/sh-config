import React, {useEffect, useState} from 'react';
import {ConfigStorageIndex, deleteConfig, loadConfig, loadConfigIndexes} from '../models/ConfigStorage';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import IconButton from '@mui/material/IconButton';
import ListItemSecondaryAction from '@mui/material/ListItemSecondaryAction';
import DeleteIcon from '@mui/icons-material/Delete';
import {KeyConfigState} from '../types';
import {convertLegacyCombinationOrder, SHConConfig, shConfigToKeyConfigState} from '../models/SHConConfig';
import {CombinationOrderDialog} from './CombinationOrderDialog';

interface LegacyConfig {
  readonly storageIndex: ConfigStorageIndex;
  readonly config: SHConConfig;
  readonly converted: SHConConfig;
}

interface SavedConfigsPanelProps {
  onLoad(config: KeyConfigState): void;
}

export const SavedConfigsPanel: React.FC<SavedConfigsPanelProps> = ({onLoad}) => {
  const [storageIndexes, setStorageIndexes] = useState<ConfigStorageIndex[]>([]);
  const [legacyConfig, setLegacyConfig] = useState<LegacyConfig>();
  useEffect(() => {
    setStorageIndexes(loadConfigIndexes());
  }, []);

  const load = (storageIndex: ConfigStorageIndex) => {
    const config = loadConfig(storageIndex.id);
    const converted = convertLegacyCombinationOrder(config);
    if (converted) {
      setLegacyConfig({storageIndex, config, converted});
    } else {
      onLoad(shConfigToKeyConfigState(storageIndex, config));
    }
  };

  const remove = (storageIndex: ConfigStorageIndex) => {
    if (window.confirm(`${storageIndex.label} を削除してよろしいですか？`)) {
      setStorageIndexes(deleteConfig(storageIndex.id));
    }
  };

  return (
    <>
      <List>
        {storageIndexes.map((storageIndex) => (
          <ListItem button={true} onClick={() => load(storageIndex)} key={storageIndex.id}>
            <ListItemText>{`${storageIndex.label} : ${new Date(storageIndex.createdAt).toISOString()}`}</ListItemText>
            <ListItemSecondaryAction>
              <IconButton edge="end" aria-label="delete" onClick={() => remove(storageIndex)}>
                <DeleteIcon />
              </IconButton>
            </ListItemSecondaryAction>
          </ListItem>
        ))}
      </List>
      {legacyConfig && (
        <CombinationOrderDialog
          onClose={() => setLegacyConfig(undefined)}
          onSelectAsDisplayed={() => onLoad(shConfigToKeyConfigState(legacyConfig.storageIndex, legacyConfig.config))}
          onSelectAsDevice={() => onLoad(shConfigToKeyConfigState(legacyConfig.storageIndex, legacyConfig.converted))}
        />
      )}
    </>
  );
};
