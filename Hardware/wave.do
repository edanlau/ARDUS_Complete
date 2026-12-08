onerror {resume}
quietly virtual signal -install /tb_ov9281_top/dut { (context /tb_ov9281_top/dut )&{raw_lane[1] ,raw_lane[0] }} raw_lanes_1_0
quietly WaveActivateNextPane {} 0
add wave -noupdate /tb_ov9281_top/m_axis_aclk
add wave -noupdate /tb_ov9281_top/mipi_lp_hs_valid
add wave -noupdate -radix hexadecimal /tb_ov9281_top/dut/raw_lanes_1_0
add wave -noupdate /tb_ov9281_top/m_axis_tvalid
add wave -noupdate /tb_ov9281_top/m_axis_tuser
add wave -noupdate -radix hexadecimal /tb_ov9281_top/m_axis_tdata
TreeUpdate [SetDefaultTree]
WaveRestoreCursors {{Cursor 1} {735164 ps} 0}
quietly wave cursor active 1
configure wave -namecolwidth 150
configure wave -valuecolwidth 100
configure wave -justifyvalue left
configure wave -signalnamewidth 1
configure wave -snapdistance 10
configure wave -datasetprefix 0
configure wave -rowmargin 4
configure wave -childrowmargin 2
configure wave -gridoffset 0
configure wave -gridperiod 1
configure wave -griddelta 40
configure wave -timeline 0
configure wave -timelineunits ns
update
WaveRestoreZoom {535 ns} {845 ns}
