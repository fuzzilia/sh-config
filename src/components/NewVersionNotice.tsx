import React, {useState} from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import {styled} from '@mui/material';

/**
 * 新しいバージョンの設定画面の場所 (このページからの相対パス)。
 * ビルドすると、この画面は docs/index.html、新しいバージョンは docs/next/index.html に出力される。
 */
export const nextVersionUrl = 'next/index.html';

const dismissedKey = 'sh-config/next-version-notice-dismissed';

function loadDismissed(): boolean {
  try {
    return window.localStorage.getItem(dismissedKey) === '1';
  } catch {
    return false;
  }
}

function saveDismissed(): void {
  try {
    window.localStorage.setItem(dismissedKey, '1');
  } catch {
    // 保存できなくても、この表示の間は閉じたままにする
  }
}

const NoticeAlert = styled(Alert)`
  margin: ${({theme}) => theme.spacing(2)};
  align-items: center;

  & .MuiAlert-action {
    align-items: center;
    padding-top: 0;
    gap: ${({theme}) => theme.spacing(1)};
  }
`;

const OpenButton = styled(Button)`
  white-space: nowrap;
` as typeof Button;

/** 新しいバージョンの設定画面があることのお知らせ。閉じると、このブラウザでは次から表示しない。 */
export const NewVersionNotice: React.FC = () => {
  const [dismissed, setDismissed] = useState<boolean>(loadDismissed);
  if (dismissed) {
    return null;
  }
  const dismiss = () => {
    saveDismissed();
    setDismissed(true);
  };
  return (
    <NoticeAlert
      severity="info"
      action={
        <>
          <OpenButton color="inherit" size="small" variant="outlined" href={nextVersionUrl}>
            新しいバージョンを開く
          </OpenButton>
          <IconButton aria-label="お知らせを閉じる" color="inherit" size="small" onClick={dismiss}>
            <CloseIcon fontSize="inherit" />
          </IconButton>
        </>
      }
    >
      新しいバージョンの設定画面を試験公開しています。この画面で保存した設定は、新しいバージョンに取り込めます。
      この画面もこれまでどおり使えます。
    </NoticeAlert>
  );
};
