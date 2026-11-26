Cry_Mamoswine:
	channel_count 3
	channel 5, Cry_Mamoswine_Ch5
	channel 6, Cry_Mamoswine_Ch6
	channel 8, Cry_Mamoswine_Ch8

Cry_Mamoswine_Ch5:
	duty_cycle_pattern 3, 3, 1, 1
	square_note 6, 15, 2, 1280
	square_note 12, 14, 3, 1200
	square_note 4, 12, 2, 1240
	square_note 16, 11, 1, 1120
	sound_ret

Cry_Mamoswine_Ch6:
	duty_cycle_pattern 1, 0, 1, 0
	square_note 6, 12, 2, 1250
	square_note 12, 11, 3, 1170
	square_note 4, 10, 2, 1210
	square_note 16, 9, 1, 1090
	sound_ret

Cry_Mamoswine_Ch8:
	noise_note 4, 13, 2, 92
	noise_note 10, 12, 3, 108
	noise_note 20, 10, 1, 124
	sound_ret
