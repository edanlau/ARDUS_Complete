`timescale 1ns / 1ps

module tb_ov9281_top;

    reg        mipi_clk_p;
    reg [1:0]  mipi_data_p;
    reg        mipi_lp_hs_valid;
    reg        m_axis_aclk;
    reg        m_axis_aresetn;

    wire [31:0] m_axis_tdata;
    wire [3:0]  m_axis_tkeep;
    wire        m_axis_tvalid;
    reg         m_axis_tready;
    wire        m_axis_tlast;
    wire        m_axis_tuser;
    wire        frame_end_irq;

    ov9281_mipi_axis_top_altera #(
        .AXI_CLK_FREQ_MHZ(100),
        .PREPEND_HEADER(1)
    ) dut (
        .mipi_clk_p       (mipi_clk_p),
        .mipi_data_p      (mipi_data_p),
        .mipi_lp_hs_valid (mipi_lp_hs_valid),
        .tpg_enable       (1'b0),
        .m_axis_aclk      (m_axis_aclk),
        .m_axis_aresetn   (m_axis_aresetn),
        .m_axis_tdata     (m_axis_tdata),
        .m_axis_tkeep     (m_axis_tkeep),
        .m_axis_tvalid    (m_axis_tvalid),
        .m_axis_tready    (m_axis_tready),
        .m_axis_tlast     (m_axis_tlast),
        .m_axis_tuser     (m_axis_tuser),
        .frame_end_irq    (frame_end_irq)
    );

    // 200 MHz MIPI clock (5 ns period) & 100 MHz AXI clock (10 ns period)
    always #2.5 mipi_clk_p = ~mipi_clk_p;
    always #5.0 m_axis_aclk = ~m_axis_aclk;

    // Task to feed aligned bytes directly into Stage 2 & 3 (bypassing ALTLVDS PLL lock delay)
    task force_aligned_word(input [7:0] lane0_byte, input [7:0] lane1_byte);
        begin
            @(posedge dut.byte_clk);
            force dut.raw_lane[0] = lane0_byte;
            force dut.raw_lane[1] = lane1_byte;
        end
    endtask

    initial begin
        mipi_clk_p       = 0;
        mipi_data_p      = 2'b00;
        mipi_lp_hs_valid = 0;
        m_axis_aclk      = 0;
        m_axis_aresetn   = 0;
        m_axis_tready    = 1;

        // 1. Reset system
        #100;
        m_axis_aresetn = 1;
        #200; // Wait for ALTLVDS PLL to lock and start toggling byte_clk

		  $display("--- 1. Sending Frame Start Short Packet ---");
        @(posedge dut.byte_clk);
        mipi_lp_hs_valid = 1;
        force_aligned_word(8'h00, 8'h00); // Preamble
        force_aligned_word(8'hB8, 8'hB8); // SoT Sync (0xB8)
        force_aligned_word(8'h00, 8'h00); // DT = 0x00 (Frame Start), WC_lo = 0x00
        force_aligned_word(8'h00, 8'h00); // WC_hi = 0x00, Hamming ECC = 0x00
        force_aligned_word(8'h00, 8'h00); // Flush pipeline
        force_aligned_word(8'h00, 8'h00);
        @(posedge dut.byte_clk);
        mipi_lp_hs_valid = 0;
        release dut.raw_lane[0];
        release dut.raw_lane[1];

        #100;

        $display("--- 2. Sending RAW8 Long Packet (4 pixels) ---");
        @(posedge dut.byte_clk);
        mipi_lp_hs_valid = 1;
        force_aligned_word(8'h00, 8'h00); // Preamble
        force_aligned_word(8'hB8, 8'hB8); // SoT Sync (0xB8)
        force_aligned_word(8'h2A, 8'h04); // DT = 0x2A (RAW8), WC_lo = 4 bytes
        force_aligned_word(8'h00, 8'h33); // WC_hi = 0x00, Hamming ECC = 0x33
        force_aligned_word(8'hAA, 8'h55); // Pixel 0 = 0xAA, Pixel 1 = 0x55
        force_aligned_word(8'h12, 8'h34); // Pixel 2 = 0x12, Pixel 3 = 0x34
        // force_aligned_word(8'h69, 8'hE5); // CRC-16 = 0xE569 (LSB first)
        force_aligned_word(8'h6A, 8'h16); // Exact CRC-16 = 0x166A (LSB=0x6A, MSB=0x16)
        force_aligned_word(8'h00, 8'h00); // 1 cycle to shift CRC into aligned_data
        @(posedge dut.byte_clk);
        mipi_lp_hs_valid = 0;
        release dut.raw_lane[0];
        release dut.raw_lane[1];

        #500;
        $display("--- Simulation Finished ---");
        $stop;
    end

endmodule