import React from 'react';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';

interface CombinationOrderDialogProps {
  readonly onClose: () => void;
  readonly onSelectAsDisplayed: () => void;
  readonly onSelectAsDevice: () => void;
}

export const CombinationOrderDialog: React.FC<CombinationOrderDialogProps> = ({
  onClose,
  onSelectAsDisplayed,
  onSelectAsDevice,
}) => {
  return (
    <Dialog open={true} onClose={onClose} fullWidth={true} maxWidth="sm">
      <DialogTitle>組み合わせボタンの割り当ての確認</DialogTitle>
      <DialogContent>
        <Typography paragraph>
          以前の設定ツールには、一部の組み合わせボタンの割り当てが、画面とは入れ替わってデバイスに書き込まれる不具合がありました。この設定も当てはまります。
        </Typography>
        <Typography paragraph>
          「画面で設定したとおりに開く」を選ぶと、次に書き込んだときにデバイスの動きが画面のとおりに変わります。
        </Typography>
        <Typography paragraph>
          「デバイスの動きに合わせて開く」を選ぶと、以前のツールで書き込んだときの動きに合わせて画面の割り当てを入れ替えます。書き込んでもデバイスの動きは変わりません。
        </Typography>
        <Typography>どちらも「ブラウザに保存」を押すと、次からはこの確認は出ません。</Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>キャンセル</Button>
        <Button variant="outlined" onClick={onSelectAsDevice}>
          デバイスの動きに合わせて開く
        </Button>
        <Button variant="contained" onClick={onSelectAsDisplayed}>
          画面で設定したとおりに開く
        </Button>
      </DialogActions>
    </Dialog>
  );
};
